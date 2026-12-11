// Information and cost MODEL (not a measurement). Every input is a stated
// assumption; measured constants are passed in explicitly and labelled.
// Usage: node experiments/arch/model.mjs [measured.json]
import { readFileSync } from 'node:fs';

const EGRESS_USD_PER_GB = 0.05, CPU_USD_PER_CORE_MIN = 0.000463, SECONDS_30D = 2_592_000;
const usdPerMonth = (bytesPerSecond, cores = 0) => bytesPerSecond * SECONDS_30D / 1e9 * EGRESS_USD_PER_GB + cores * 43_200 * CPU_USD_PER_CORE_MIN;

// A crowd of N in one place, everyone's view covering the whole crowd.
function essential({ N, writerFraction, writeRate, walkerFraction, moveRate, tickHz = 20, cellBytes = 9, cursorBytes = 7 }) {
  // Information a viewer must receive: every visible cell change and every
  // visible cursor position, cursor moves coalesced to the display tick.
  const writes = N * writerFraction * writeRate;               // cells/s
  const moves = Math.min(N * walkerFraction * moveRate, N * walkerFraction * tickHz);
  const perViewer = writes * cellBytes + moves * cursorBytes;   // B/s at a compact binary bound
  return { writesPerSecond: writes, movesPerSecond: moves, perViewerBytes: perViewer, totalBytes: perViewer * N };
}

const scenarios = [
  { name: 'release mix', writerFraction: .02, writeRate: 3, walkerFraction: .08, moveRate: .5 },
  { name: 'heavy mix', writerFraction: .10, writeRate: 3, walkerFraction: .10, moveRate: 2.5 },
];
const out = { assumptions: { EGRESS_USD_PER_GB, CPU_USD_PER_CORE_MIN, note: 'all viewers see the whole crowd; no CDN; no TLS overhead' }, essential: [] };
for (const s of scenarios) for (const N of [300, 1000, 3000, 10000]) {
  const e = essential({ N, ...s });
  out.essential.push({ scenario: s.name, N, ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, Math.round(v)])),
    usdPerMonthIfConstant: +usdPerMonth(e.totalBytes).toFixed(0), usdPerUserHour: +(usdPerMonth(e.perViewerBytes) / 720).toFixed(5) });
}

// Peer-to-peer mesh: each mover uploads to N-1 peers; browsers cap peer connections.
out.p2p = [300, 1000, 3000].map(N => ({ N, connectionsPerClient: N - 1,
  moverUplinkBytesPerSecond: Math.round(2.5 * 7 * (N - 1)), writerUplinkBytesPerSecond: Math.round(3 * 9 * (N - 1)) }));

// Per-viewer cap (LOD): bound bytes per viewer regardless of crowd density.
out.perViewerCap = [1000, 2000, 4000].map(cap => ({ capBytesPerSecond: cap, usdPerUserHour: +(usdPerMonth(cap) / 720).toFixed(5),
  usdPerMonthAt1000Concurrent: +usdPerMonth(cap * 1000).toFixed(0) }));

if (process.argv[2]) {
  const measured = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  out.measuredCost = measured.map(m => ({ run: m.mode + ' ' + m.peers + ' ' + m.mix, egressBytesPerSecond: m.egressBytesPerSecond,
    cores: +m.server.cores.toFixed(3), usdPerMonthIfConstant: +usdPerMonth(m.egressBytesPerSecond, m.server.cores).toFixed(0),
    usdPerUserHour: +(usdPerMonth(m.egressBytesPerSecond, m.server.cores) / 720 / m.peers).toFixed(5) }));
}
console.log(JSON.stringify(out, null, 1));
