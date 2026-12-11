// Same-condition comparison of propagation structures. Loopback only; never
// targets a public deployment. Usage:
//   node experiments/arch/crowd.mjs MODE PEERS SECONDS MIX OUT.json
//   MODE: observer | observer-open | regions      MIX: release | heavy
// All participants start in one 33x17 plaza (worst case for the goal).
import { fork } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [mode, peersArg, secondsArg, mix = 'release', out] = process.argv.slice(2);
const N = Number(peersArg), seconds = Number(secondsArg);
const GENERATORS = Number(process.env.ARCH_GENERATORS || 3);
const rng = (seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)(12345);
const int = n => Math.floor(rng() * n);
const q = (values, p) => { if (!values.length) return null; const v = Float64Array.from(values).sort(); return +v[Math.min(v.length - 1, Math.ceil(v.length * p) - 1)].toFixed(1); };
const MIXES = {
  // Same shape as the previous release workload: 2% writers at ~3/s, 8% walkers (5 steps every ~10 s).
  release: { writers: .02, walkers: .08, walkerBurstEveryMs: 10000 },
  // Heavier human activity: 10% writing at ~3/s, 10% walking 5 steps every ~2 s.
  heavy: { writers: .10, walkers: .10, walkerBurstEveryMs: 2000 },
};
const M = MIXES[mix];
const writers = Math.max(1, Math.round(N * M.writers)), walkers = Math.round(N * M.walkers);
const sampledReaders = Math.min(60, N - writers - walkers);
const people = [];
for (let i = 0; i < N; i++) {
  const role = i < writers ? 'writer' : i < writers + walkers ? 'walker' : 'reader';
  people.push({ i, role, x: 240 + int(33), y: 120 + int(17), view: i % 4 === 0 ? { cols: 150, rows: 50 } : { cols: 52, rows: 40 },
    sampled: role === 'reader' && i < writers + walkers + sampledReaders });
}
const events = [], total = seconds * 1000;
const texts = ['한', '글', 'a', '中', '🙂', '가'];
for (let i = 0; i < writers; i++) for (let t = rng() * 333, n = 0; t < total; t += (1000 / 3) * (0.72 + 0.56 * rng()), n++)
  events.push({ t, i, action: { kind: 'type', text: n % 12 === 11 ? '\n' : n % 5 === 4 ? ' ' : texts[n % 6] } });
for (let i = writers; i < writers + walkers; i++) for (let t = -M.walkerBurstEveryMs + rng() * M.walkerBurstEveryMs; t < total; t += M.walkerBurstEveryMs * (0.85 + 0.3 * rng())) {
  const dx = rng() < 0.5 ? 2 : -2, dy = int(3) - 1;
  for (let k = 0; k < 5; k++) { const time = t + k * 50; if (time >= 0 && time < total) events.push({ t: time, i, action: { kind: 'move', dx, dy, newOrigin: true } }); }
}
let arrival = 0;
for (let t = 600; t < total; t += 1200000 / N) events.push({ t, i: writers + walkers + sampledReaders + (arrival++ % (N - writers - walkers - sampledReaders)), replace: true });
events.sort((a, b) => a.t - b.t);

const here = dirname(fileURLToPath(import.meta.url));
const config = { propagation: ['regions', 'regions2', 'pull'].includes(mode) ? 'regions' : 'observer', maxParticipants: N + 64,
  ...(mode === 'observer-open' ? { actionRate: 1_000_000, actionBurst: 1_000_000 } : {}) };
const server = fork(here + '/serve.mjs', [JSON.stringify(config)], { execArgv: (process.env.ARCH_SERVER_EXEC || '').split(' ').filter(Boolean), stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, TEXTWORLD_REGION_PULL: mode === 'pull' ? '1' : '' } });
const once = (child, kind) => new Promise((resolve, reject) => {
  const on = m => { if (m.kind === kind) { child.off('message', on); resolve(m); } };
  child.on('message', on); child.once('exit', code => reject(Error(kind + ': exited ' + code)));
});
const { port } = await once(server, 'ready');
const gens = Array.from({ length: GENERATORS }, () => fork(here + '/gen.mjs', [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
const joinStarted = performance.now();
const joined = await Promise.all(gens.map((g, k) => { const r = once(g, 'joined'); g.send({ kind: 'init', cfg: { port, mode: ['pull', 'regions2'].includes(mode) ? mode : config.propagation, people: people.filter(p => p.i % GENERATORS === k) } }); return r; }));
const joinSeconds = (performance.now() - joinStarted) / 1000;
console.error(mode, N, 'joined in', joinSeconds.toFixed(1), 's; failures', joined.reduce((a, j) => a + j.failures, 0));
await new Promise(r => setTimeout(r, 1500));
const started = once(server, 'started');
server.send({ kind: 'start' });
const { seq: baseSeq } = await started;
const start = performance.timeOrigin + performance.now() + 500;
const done = gens.map(g => once(g, 'done'));
gens.forEach((g, k) => g.send({ kind: 'start', start, duration: total, events: events.filter(e => e.i % GENERATORS === k) }));
await new Promise(r => setTimeout(r, total + 500));
const stopped = once(server, 'stopped');
server.send({ kind: 'stop' });
const serverStats = await stopped;
const results = (await Promise.all(done)).map(d => d.stats);
gens.forEach(g => g.send({ kind: 'exit' })); server.send({ kind: 'exit' });

const merge = key => results.flatMap(r => r[key]);
const sentAt = new Map(merge('sentWrites'));
const receive = [];
for (const [version, at] of merge('seen')) if (version > baseSeq && sentAt.has(version)) receive.push(at - sentAt.get(version));
const errors = {};
for (const r of results) for (const [k, v] of Object.entries(r.errors)) errors[k] = (errors[k] || 0) + v;
const sum = key => results.reduce((a, r) => a + r[key], 0);
const bytes = sum('bytes');
const summary = {
  mode, mix, peers: N, seconds, writers, walkers, sampledReaders, generators: GENERATORS, node: process.version,
  joinSeconds: +joinSeconds.toFixed(1), joinP95ms: q(joined.flatMap(j => j.joinMs), .95), joinFailures: joined.reduce((a, j) => a + j.failures, 0),
  offered: sum('sent'), acked: sum('acked'), rejected: Object.values(errors).reduce((a, b) => a + b, 0), errors, pendingAtEnd: sum('pending'),
  ackP50: q(merge('ackMs'), .5), ackP95: q(merge('ackMs'), .95), ackP99: q(merge('ackMs'), .99),
  othersReceiveP50: q(receive, .5), othersReceiveP95: q(receive, .95), othersReceiveP99: q(receive, .99), othersReceiveSamples: receive.length,
  rejoinP50: q(merge('rejoinMs'), .5), rejoinP95: q(merge('rejoinMs'), .95), rejoins: merge('rejoinMs').length,
  unexpectedCloses: sum('unexpectedCloses'), regionGaps: sum('gaps'), resyncs: sum('resyncs'),
  egressBytesPerSecond: Math.round(bytes / (seconds + 3)), egressPerPeerBytesPerSecond: Math.round(bytes / (seconds + 3) / N),
  generatorCores: results.map(r => +(r.cores || 0).toFixed(2)),
  server: serverStats,
};
console.log(JSON.stringify(summary, null, 1));
if (out) { await mkdir(dirname(out), { recursive: true }); await writeFile(out, JSON.stringify(summary, null, 1) + '\n'); }
process.exit(0);
