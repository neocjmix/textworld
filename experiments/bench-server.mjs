// Server load probe on the current browser protocol (region frames, event
// weathering, the production world size). The server runs in a child process
// on a disposable on-disk database; N WebSocket clients, each from its own
// loopback address, type one Korean syllable every `interval` ms. Reports
// write ACK latency, the time until another participant sees a write, server
// CPU and event-loop delay, RSS and bytes sent. Local only.
// Usage: node experiments/bench-server.mjs [peers=32] [layout=hotspot|uniform] [seconds=10] [interval=1000]
import { fork } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

if (process.argv[2] === '--server') {
  const { createTextworld } = await import('../server/index.js');
  const dir = await mkdtemp(join(tmpdir(), 'tw-bench-'));
  const app = createTextworld({ storagePath: join(dir, 'world.sqlite') });
  const { port } = await app.listen(0, '127.0.0.1');
  const delay = monitorEventLoopDelay({ resolution: 5 });
  let cpu0, elu0;
  process.on('message', async message => {
    if (message === 'start') { delay.reset(); delay.enable(); cpu0 = process.cpuUsage(); elu0 = performance.eventLoopUtilization(); process.send({ started: true }); }
    if (message === 'finish') {
      const cpu = process.cpuUsage(cpu0), elu = performance.eventLoopUtilization(elu0);
      delay.disable();
      process.send({ cpuMs: Math.round((cpu.user + cpu.system) / 1000), elu: +elu.utilization.toFixed(3),
        loopP99Ms: +(delay.percentile(99) / 1e6).toFixed(1), loopMaxMs: +(delay.max / 1e6).toFixed(1),
        rssMB: Math.round(process.memoryUsage().rss / 1048576), cells: app.world.cells.size, size: [app.world.width, app.world.height] });
      await app.close(); await rm(dir, { recursive: true, force: true }); process.exit(0);
    }
  });
  process.send({ port, size: [app.world.width, app.world.height] });
} else {
  const { connect } = await import('../tests/ws-client.js');
  const [peers = 32, layout = 'hotspot', seconds = 10, interval = 1000] = process.argv.slice(2).map((v, i) => i === 1 ? v : Number(v));
  const server = fork(fileURLToPath(import.meta.url), ['--server'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const reply = () => new Promise(resolve => server.once('message', resolve));
  const { port, size } = await reply();
  const quant = (list, p) => { const s = [...list].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(1) : null; };
  const clients = [];
  for (let i = 0; i < peers; i++) {
    const client = connect(`ws://127.0.0.1:${port}/ws`, { localAddress: `127.0.${1 + (i >> 8)}.${2 + (i & 255)}` });
    await client.next(m => m.type === 'snapshot', 0, 10000);
    // Hotspot: everyone within one 64×32 patch, a row apart; uniform: spread over the world.
    const [x, y] = layout === 'hotspot' ? [1000 + (i % 4) * 14, 500 + Math.floor(i / 4) * 2] : [(i * 977) % size[0], (i * 541) % size[1]];
    await client.locate(x, y);
    clients.push({ client, x, y, n: 0 });
  }
  await new Promise(r => setTimeout(r, 500));
  const acks = [], seen = [], sentAt = new Map();
  let sent = 0, errors = 0;
  const watcher = clients[1]?.client;
  server.send('start'); await reply();
  const t0 = performance.now();
  const timers = clients.map((c, i) => setTimeout(function tick() {
    if (performance.now() - t0 > seconds * 1000) return;
    const id = `w${i}-${c.n}`, x = c.x + 2 * (c.n % 6);
    sentAt.set(id, performance.now()); sent++;
    c.client.send({ type: 'write', id, epoch: c.client.state.world.epoch, x, y: c.y, text: '가' });
    c.client.next(m => (m.type === 'ack' || m.type === 'error') && m.id === id, 0, 15000)
      .then(m => { if (m.type === 'error') errors++; else acks.push(performance.now() - sentAt.get(id)); }).catch(() => errors++);
    if (layout === 'hotspot' && watcher && i !== 1) {
      const key = `${x},${c.y}`, at = performance.now(), after = watcher.messages.length;
      watcher.next(m => m.type === 'view' && m.observation.cells.some(cell => `${cell.x},${cell.y}` === key && cell.version), after, 15000)
        .then(() => seen.push(performance.now() - at)).catch(() => {});
    }
    c.n++;
    timers[i] = setTimeout(tick, interval);
  }, (interval / peers) * i));
  await new Promise(r => setTimeout(r, seconds * 1000 + 3000));
  timers.forEach(clearTimeout);
  server.send('finish'); const stats = await reply();
  for (const { client } of clients) client.socket.close();
  console.log(JSON.stringify({ peers, layout, seconds, interval, offeredPerSec: +(peers * 1000 / interval).toFixed(1), sent, acked: acks.length, errors,
    ackP50: quant(acks, .5), ackP95: quant(acks, .95), ackMax: quant(acks, 1), seenP50: quant(seen, .5), seenP95: quant(seen, .95),
    cpuPerWriteMs: +(stats.cpuMs / Math.max(1, sent)).toFixed(2), ...stats }));
  process.exit(0);
}
