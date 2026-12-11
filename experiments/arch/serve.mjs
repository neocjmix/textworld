// Local server under test. Started by crowd.mjs with a JSON config. Loopback only.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createTextworld } from '../../server/index.js';
import { EXPIRY_AGE_MS } from '../../shared/freshness.js';

const config = JSON.parse(process.argv[2]);
const directory = await mkdtemp(join(tmpdir(), 'tw-arch-'));
let seedClock = Date.now() - EXPIRY_AGE_MS + 20_000;
const app = createTextworld({ storagePath: join(directory, 'world.sqlite'), trustProxy: false, metricsEnabled: true,
  propagation: config.propagation, actionRate: config.actionRate ?? 240, actionBurst: config.actionBurst ?? 192,
  maxParticipants: config.maxParticipants, now: () => seedClock ?? Date.now() });
app.world.resize(512, 256, [], { seed: 1 });
app.world.reserveAuthor('earlier-local-writers', 0);
// 6,000 aged glyphs (75% two-cell), spread over 170 s of age so expiry is continuous.
for (let n = 0; n < 6000; n++) {
  seedClock += 28;
  const point = (n * 34211 + 93) % 65536;
  app.world.applyWrite({ author: 'earlier-local-writers', id: 'seed-' + n, epoch: app.world.epoch,
    x: 2 * (point % 256), y: Math.floor(point / 256), text: n % 4 === 0 ? 'A' : '가' });
}
seedClock = null;
const { port } = await app.listen(0, '127.0.0.1');
const loop = monitorEventLoopDelay({ resolution: 10 });
let cpu, wall;
const counters = {};
const record = app.measurements.record.bind(app.measurements);
app.measurements.record = (name, value = 1) => {
  if (counting && (name.startsWith('regions.') || name.startsWith('overload.') || name.startsWith('ws.') || name.startsWith('presence.') || name.startsWith('delivery.') || name === 'commit.ms')) {
    const c = counters[name] ??= { n: 0, sum: 0, max: 0 };
    c.n++; c.sum += value; c.max = Math.max(c.max, value);
  }
  return record(name, value);
};
let counting = false;
process.on('message', message => {
  if (message.kind === 'start') { counting = true; loop.reset(); loop.enable(); cpu = process.cpuUsage(); wall = performance.now();
    process.send({ kind: 'started', seq: app.world.seq }); }
  if (message.kind === 'stop') {
    const used = process.cpuUsage(cpu), seconds = (performance.now() - wall) / 1000;
    loop.disable(); counting = false;
    process.send({ kind: 'stopped', cores: (used.user + used.system) / 1e6 / seconds, seconds,
      rssMiB: process.memoryUsage().rss / 2 ** 20, loopP99ms: loop.percentile(99) / 1e6, loopMaxMs: loop.max / 1e6,
      world: { width: app.world.width, height: app.world.height, epoch: app.world.epoch, ink: app.world.ink },
      counters: Object.fromEntries(Object.entries(counters).map(([k, c]) => [k, { n: c.n, mean: +(c.sum / c.n).toFixed(3), sum: +c.sum.toFixed(1), max: +c.max.toFixed(2) }])) });
  }
  if (message.kind === 'exit') app.close().then(() => process.exit(0));
});
process.send({ kind: 'ready', port });
