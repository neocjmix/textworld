// What fills the JS heap of a phone over scenery: one heap snapshot, summed by
// constructor. Run against a local server: node experiments/heap-scenery.mjs <site> <x> <y>
import { chromium, devices } from 'playwright';
const [site = 'http://localhost:3312', x = 1330, y = 560] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ ...devices['iPhone 13'] });
await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
await page.goto(`${site}/#x=${x}&y=${y}`);
await page.waitForFunction(() => window.textworld?.inspect().thingSprites > 0, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(12000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage');
const used = await cdp.send('Runtime.getHeapUsage');
const chunks = []; cdp.on('HeapProfiler.addHeapSnapshotChunk', e => chunks.push(e.chunk));
await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
const snap = JSON.parse(chunks.join('')), m = snap.snapshot.meta, F = m.node_fields.length, types = m.node_types[0];
const iType = m.node_fields.indexOf('type'), iName = m.node_fields.indexOf('name'), iSize = m.node_fields.indexOf('self_size');
const sums = new Map(); let total = 0;
for (let i = 0; i < snap.nodes.length; i += F) {
  const type = types[snap.nodes[i + iType]], size = snap.nodes[i + iSize];
  const name = type === 'object' || type === 'native' ? type + ':' + snap.strings[snap.nodes[i + iName]].slice(0, 50) : type;
  sums.set(name, (sums.get(name) || 0) + size); total += size;
}
console.log('usedHeap', (used.usedSize / 1e6).toFixed(1), 'MB; snapshot self total', (total / 1e6).toFixed(1), 'MB');
for (const [k, v] of [...sums].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log((v / 1e6).toFixed(2).padStart(7), 'MB', k);
// Who holds the biggest buffers: walk retainers a few steps up.
const E = m.edge_fields.length, iEdges = m.node_fields.indexOf('edge_count'), iTo = m.edge_fields.indexOf('to_node'), iEType = m.edge_fields.indexOf('type'), iEName = m.edge_fields.indexOf('name_or_index');
const eTypes = m.edge_types[0], parents = new Map();
for (let i = 0, e = 0; i < snap.nodes.length; i += F) for (let k = snap.nodes[i + iEdges]; k > 0; k--, e += E) {
  const to = snap.edges[e + iTo], t = eTypes[snap.edges[e + iEType]];
  if (t === 'weak') continue;
  const label = t === 'element' || t === 'hidden' ? '[' + snap.edges[e + iEName] + ']' : snap.strings[snap.edges[e + iEName]];
  if (!parents.has(to)) parents.set(to, []); parents.get(to).push([i, label]);
}
const label = i => types[snap.nodes[i + iType]] + ':' + snap.strings[snap.nodes[i + iName]].slice(0, 40);
const big = [];
for (let i = 0; i < snap.nodes.length; i += F) if (snap.strings[snap.nodes[i + iName]].includes('JSArrayBufferData')) big.push(i);
big.sort((a, b) => snap.nodes[b + iSize] - snap.nodes[a + iSize]);
console.log('buffers', big.length, 'sizes MB', big.slice(0, 12).map(i => (snap.nodes[i + iSize] / 1e6).toFixed(2)).join(' '));
for (const i of big.slice(0, 6)) {
  const path = []; let at = i, seen = new Set();
  for (let d = 0; d < 9 && parents.get(at); d++) { const [up, l] = parents.get(at).find(([u]) => !seen.has(u)) || []; if (up === undefined) break; seen.add(up); path.push(l + ' <- ' + label(up)); at = up; }
  console.log((snap.nodes[i + iSize] / 1e6).toFixed(2), 'MB:', path.join(' | '));
}
const info = await page.evaluate(() => window.textworld.inspect());
console.log(Object.fromEntries(Object.entries(info).filter(([k]) => /thing|sprite/i.test(k))));
await browser.close();
