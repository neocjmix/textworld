// Writes the scenery scene onto a live map through the public WebSocket, the
// same path and policy a browser visitor uses (no admin route, no DB writes).
// Usage: node experiments/scenery/stage.mjs <http(s)://host> [dx dy] [--writers N] [--minutes M] [--scene scene2]
// The scene's top-left is placed at the shared start + (dx, dy).
import { WebSocket } from 'ws';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { readFileSync, existsSync } from 'node:fs';
import { WIRE_VERSION } from '../../shared/wire.js';
import { decodeBinary } from '../../shared/regions.js';
const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : fallback; };
const base = new URL(args[0] || 'http://127.0.0.1:3000');
const [dx, dy] = [Number(args[1] ?? -40), Number(args[2] ?? -12)];
const writers = flag('--writers', 3), minutes = flag('--minutes', 10);
// --scene NAME picks experiments/scenery/NAME.mjs (default: scene).
const sceneName = args.includes('--scene') ? args[args.indexOf('--scene') + 1] : 'scene';
const { SCENE } = await import(`./${sceneName}.mjs`);
const deadline = Date.now() + minutes * 60000;
const wsURL = (base.protocol === 'https:' ? 'wss://' : 'ws://') + base.host + '/ws';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Behind an HTTPS proxy (a sandbox), tunnel the WebSocket with CONNECT.
const proxy = base.protocol === 'https:' && (process.env.HTTPS_PROXY || process.env.https_proxy);
const caFile = process.env.NODE_EXTRA_CA_CERTS || '/root/.ccr/ca-bundle.crt';
class TunnelAgent extends https.Agent {
  createConnection(options, done) {
    const p = new URL(proxy);
    const req = http.request({ host: p.hostname, port: p.port, method: 'CONNECT', path: `${options.host}:${options.port || 443}`,
      headers: p.username ? { 'Proxy-Authorization': 'Basic ' + Buffer.from(decodeURIComponent(p.username) + ':' + decodeURIComponent(p.password)).toString('base64') } : {} });
    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) return done(new Error('proxy CONNECT ' + res.statusCode));
      done(null, tls.connect({ socket, servername: options.host, ...(existsSync(caFile) ? { ca: [...tls.rootCertificates, readFileSync(caFile, 'utf8')] } : {}) }));
    });
    req.on('error', done);
    req.end();
  }
}
const agent = proxy ? new TunnelAgent() : undefined;

function writer(name, words, origin) {
  return new Promise((resolve) => {
    const socket = new WebSocket(wsURL, { handshakeTimeout: 8000, agent });
    const state = { epoch: null, cursor: null, world: null, sequence: 0, pending: null, written: 0, rejected: 0, limited: 0 };
    let started = false;
    const send = action => new Promise(done => {
      const id = String(++state.sequence);
      state.pending = { id, done };
      socket.send(JSON.stringify({ type: 'input', id, sequence: state.sequence, epoch: state.epoch, action }));
    });
    const receive = m => {
      if (m.type === 'snapshot') {
        state.epoch = m.world.epoch; state.world = m.world; state.cursor = m.input.state.cursor;
        if (!started) { started = true; socket.send(JSON.stringify({ type: 'hello', name, view: { cols: 80, rows: 30 }, wireVersion: WIRE_VERSION })); run(); }
      } else if (m.type === 'ack' && state.pending?.id === m.id) {
        if (m.cursor) state.cursor = m.cursor;
        const p = state.pending; state.pending = null; p.done({ ok: true });
      } else if (m.type === 'error' && state.pending && (m.id === state.pending.id || m.id == null)) {
        const p = state.pending; state.pending = null; p.done({ ok: false, status: m.status, retry: m.retryAfterMs || 0, code: m.code });
      }
    };
    socket.on('message', (raw, binary) => {
      if (binary) { if (raw[0] === 0x53) receive(decodeBinary(new Uint8Array(raw.buffer, raw.byteOffset, raw.length)).snapshot); return; }
      const value = JSON.parse(raw);
      if (Array.isArray(value)) return;
      for (const entry of value.type === 'batch' ? value.messages : [value]) receive(entry);
    });
    socket.on('error', e => console.error(name, 'socket error', e.message));
    const act = async action => {
      for (let tries = 0; tries < 200 && Date.now() < deadline; tries++) {
        const r = await Promise.race([send(action), sleep(8000).then(() => ({ ok: false, timeout: true }))]);
        if (r.ok) return true;
        if (r.status === 429) { state.limited++; await sleep(Math.max(300, r.retry)); continue; }
        state.rejected++; console.error(name, 'rejected', JSON.stringify(action), r.code ?? r.status ?? 'timeout');
        if (r.timeout) state.pending = null;
        return false;
      }
      return false;
    };
    async function run() {
      const { width, height } = state.world;
      const wrap = (v, n) => ((v % n) + n) % n;
      const short = (d, n) => { d = wrap(d, n); return d > n / 2 ? d - n : d; };
      for (const [text, x, y] of words) {
        if (Date.now() >= deadline) break;
        const tx = wrap(origin.x + x, width), ty = wrap(origin.y + y, height);
        // Move in steps the movement budget accepts.
        let arrived = true;
        for (let leg = 0; leg < 20; leg++) {
          const mx = short(tx - state.cursor.x, width), my = short(ty - state.cursor.y, height);
          if (!mx && !my) break;
          const sx = Math.max(-120, Math.min(120, mx)), sy = Math.max(-60, Math.min(60, my));
          if (!await act({ kind: 'move', dx: sx, dy: sy, newOrigin: true })) { arrived = false; break; }
        }
        // Never type anywhere but the word's own place.
        if (!arrived || state.cursor.x !== tx || state.cursor.y !== ty) { state.skipped = (state.skipped || 0) + 1; console.error(name, 'skipped', text, x, y); continue; }
        if (await act({ kind: 'type', text })) state.written += [...text].length;
      }
      socket.close(1000);
      resolve({ name, ...state, cursor: undefined, world: undefined, pending: undefined });
    }
  });
}

// The shared start: ask a probe connection where a new visitor lands.
const probe = await new Promise((resolve, reject) => {
  const socket = new WebSocket(wsURL, { handshakeTimeout: 8000, agent });
  socket.on('message', (raw, binary) => {
    let m;
    if (binary) { if (raw[0] !== 0x53) return; m = decodeBinary(new Uint8Array(raw.buffer, raw.byteOffset, raw.length)).snapshot; }
    else { const v = JSON.parse(raw); if (Array.isArray(v)) return; m = (v.type === 'batch' ? v.messages : [v]).find(e => e.type === 'snapshot'); }
    if (m?.type === 'snapshot') { resolve({ cursor: m.input.state.cursor, world: m.world }); socket.close(1000); }
  });
  socket.on('error', reject);
});
const origin = { x: probe.cursor.x + dx, y: probe.cursor.y + dy };
console.log('world', probe.world.width, 'x', probe.world.height, 'start', probe.cursor, 'scene origin', origin);
// Split the scene in horizontal bands, one writer each, written top to bottom.
const sorted = SCENE.slice().sort((a, b) => a[2] - b[2] || a[1] - b[1]);
const bands = Array.from({ length: writers }, () => []);
sorted.forEach((w, i) => bands[Math.min(writers - 1, Math.floor(i / sorted.length * writers))].push(w));
const started = Date.now();
const results = await Promise.all(bands.map((words, i) => sleep(i * 1200).then(() => writer(`풍경 ${i + 1}`, words, origin))));
console.log(JSON.stringify({ seconds: Math.round((Date.now() - started) / 1000), origin, results }, null, 1));
