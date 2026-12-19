// Renders the 3D things lab (built assets, as served in production) on an
// iPhone viewport for every shading draft and saves screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';
import { PRESETS } from '../public/things-3d.js';

const root = fileURLToPath(new URL('..', import.meta.url));
await buildAssets(root);
const app = createTextworld({ storagePath: ':memory:', staticRelease: await readAssetRelease(root) });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  await mkdir('test-results/things-lab', { recursive: true });
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  for (const preset of Object.keys(PRESETS)) {
    await page.goto(`http://127.0.0.1:${port}/things-lab.html?preset=${preset}&kind=house`);
    await page.waitForFunction(() => window.thingsLab?.ready(), null, { timeout: 60000 });
    await page.waitForTimeout(400);
    for (const [name, id] of [['closeup', 'closeup'], ['map', 'map'], ['sheet', 'sheet']]) {
      await page.locator('#' + id).screenshot({ path: `test-results/things-lab/${preset}-${name}.png` });
    }
  }
  assert.deepEqual(errors, []);
  console.log('things lab rendered', Object.keys(PRESETS).length, 'drafts');
} finally {
  await browser.close();
  await app.close();
}
