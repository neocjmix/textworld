// Load generator process: owns a slice of simulated participants.
// Writers/walkers send open-loop scheduled input; readers only receive.
// Sampled readers fully decode to time other participants' writes.
import { WebSocket } from 'ws';
import { setTimeout as sleep } from 'node:timers/promises';
import { WIRE_VERSION } from '../../shared/wire.js';
import { decodeBinary } from '../../shared/regions.js';
const abs = () => performance.timeOrigin + performance.now();
let cfg, people = new Map(), stats;
const sockets = new Map();

function fresh() {
  return { sent: 0, acked: 0, ackMs: [], offerAckMs: [], errors: {}, bytes: 0, messages: 0, seen: [], sentWrites: [],
    rejoinMs: [], unexpectedCloses: 0, gaps: 0, resyncs: 0, joinFailures: 0 };
}

function connect(p, { recording = false } = {}) {
  const started = abs();
  const url = 'ws://127.0.0.1:' + cfg.port + '/ws';
  const ws = new WebSocket(url, { localAddress: '127.' + (1 + Math.floor(p.i / 62500)) + '.' + Math.floor((p.i % 62500) / 250) + '.' + ((p.i % 250) + 2),
    handshakeTimeout: 20000, perMessageDeflate: false });
  const c = { ws, p, seq: 0, epoch: 1, placed: false, chunkSeq: new Map(), pending: new Map() };
  sockets.set(p.i, c);
  const sampled = p.sampled;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { c.timedOut = true; reject(Error('join timeout')); ws.terminate(); }, 30000);
    const place = () => ws.send(JSON.stringify({ type: 'input', id: 'place', sequence: ++c.seq, epoch: c.epoch,
      action: { kind: 'goto', x: p.x, y: p.y, newOrigin: true } }));
    ws.on('error', () => {});
    ws.on('close', () => { clearTimeout(timer); if (!c.placed) reject(Error('closed before placement')); else if (!c.replaced && stats.recording) stats.unexpectedCloses++; });
    ws.on('message', (raw, isBinary) => {
      if (stats.recording) { stats.bytes += raw.length; stats.messages++; }
      // Writers/walkers must see their ACKs; sampled readers decode everything.
      const needs = sampled || p.role !== 'reader' || !c.placed;
      if (!needs) return;
      let m;
      if (isBinary) {
        if (raw[0] !== 0x53 && !sampled) return;
        const decoded = decodeBinary(new Uint8Array(raw.buffer, raw.byteOffset, raw.length), c.width || 512);
        if (decoded.frames) { for (const f of decoded.frames) frame(c, f); return; }
        m = decoded.snapshot; c.width = m.world.width;
      } else {
        const text = raw.toString();
        if (!sampled && c.placed && !text.includes('"ack"') && !text.includes('"error"')) return;
        m = JSON.parse(text);
      }
      if (Array.isArray(m)) return; // tw3 subscription list
      for (const item of [m]) {
        if (item.type === 'snapshot') {
          c.epoch = item.world.epoch;
          if (item.regions) for (const f of item.regions.frames) frame(c, f);
          if (!c.hello) { c.hello = true; ws.send(JSON.stringify({ type: 'hello', wireVersion: WIRE_VERSION, view: p.view })); place(); }
          else if (stats.recording) stats.resyncs++;
        } else if (item.type === 'ack') {
          if (item.id === 'place') { c.placed = true; clearTimeout(timer); resolve(abs() - started); continue; }
          const input = c.pending.get(item.id);
          if (!input) continue;
          c.pending.delete(item.id);
          const at = abs();
          stats.acked++; stats.ackMs.push(at - input.at); stats.offerAckMs.push(at - input.due);
          if (input.kind === 'type' && Number.isSafeInteger(item.seq)) stats.sentWrites.push([item.seq, input.at]);
        } else if (item.type === 'error') {
          if (item.id === 'place') { if (item.status === 429) setTimeout(place, Math.max(100, item.retryAfterMs || 250)); else reject(Error(item.code)); continue; }
          if (stats.recording) stats.errors[item.code] = (stats.errors[item.code] || 0) + 1;
          if (item.id) c.pending.delete(item.id);
        }
      }
    });
  });
}

function see(c, version) {
  if (c.seenVersions?.has(version)) return;
  (c.seenVersions ??= new Set()).add(version);
  stats.seen.push([version, abs()]);
}
function frame(c, f) {
  const [, epoch, index, seq, full, , , cells] = f;
  if (epoch !== c.epoch) return;
  const last = c.chunkSeq.get(index);
  if (!full && last !== undefined && seq !== last + 1 && stats.recording) stats.gaps++;
  c.chunkSeq.set(index, seq);
  if (!full && c.p.sampled && c.placed && stats.recording) for (const row of cells) if (row[2]) see(c, row[5]);
}

async function run(events, start) {
  const churn = [];
  for (const e of events) {
    const due = start + e.t, wait = due - abs();
    if (wait >= 1) await sleep(wait);
    const c = sockets.get(e.i);
    if (!c) continue;
    if (e.replace) {
      c.replaced = true; c.ws.close();
      const t = abs();
      churn.push(connect(c.p).then(() => stats.rejoinMs.push(abs() - t)).catch(error => { stats.errors['rejoin:' + error.message] = (stats.errors['rejoin:' + error.message] || 0) + 1; }));
      continue;
    }
    if (!c.placed || c.ws.readyState !== WebSocket.OPEN) continue;
    const seq = ++c.seq, id = e.i + ':' + seq, at = abs();
    stats.sent++;
    c.pending.set(id, { at, due, kind: e.action.kind });
    c.ws.send(JSON.stringify({ type: 'input', id, sequence: seq, epoch: c.epoch, action: e.action }));
  }
  await Promise.all(churn);
}

process.on('message', async message => {
  if (message.kind === 'init') {
    cfg = message.cfg; stats = fresh();
    for (const p of cfg.people) people.set(p.i, p);
    const joinMs = [];
    const list = [...people.values()];
    for (let k = 0; k < list.length; k += 16) {
      const results = await Promise.allSettled(list.slice(k, k + 16).map(p => connect(p)));
      for (const r of results) if (r.status === 'fulfilled') joinMs.push(r.value); else stats.joinFailures++;
    }
    process.send({ kind: 'joined', joinMs, failures: stats.joinFailures });
  }
  if (message.kind === 'start') {
    stats.recording = true;
    const cpu0 = process.cpuUsage(), wall0 = performance.now();
    await run(message.events, message.start);
    const end = message.start + message.duration;
    if (end > abs()) await sleep(end - abs());
    await sleep(3000); // drain
    stats.recording = false;
    let pending = 0;
    for (const c of sockets.values()) pending += c.pending.size;
    const used = process.cpuUsage(cpu0);
    process.send({ kind: 'done', stats: { ...stats, pending, cores: (used.user + used.system) / 1000 / (performance.now() - wall0) } });
  }
  if (message.kind === 'exit') { for (const c of sockets.values()) c.ws.terminate(); setTimeout(() => process.exit(0), 200); }
});
