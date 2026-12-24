// Renders the local 3D things lab in an isolated build on an
// iPhone viewport for every shading draft and saves screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const labDir=await mkdtemp(join(tmpdir(),'literally-study-'));
let app,browser;
try {
  await buildAssets(root,labDir,{labs:true});
  app = createTextworld({ storagePath: ':memory:', staticRelease: await readAssetRelease(root,labDir) });
  const { port } = await app.listen(0, '127.0.0.1');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  await mkdir('test-results/things-lab', { recursive: true });
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  for (const mode of ['3d', '2d']) {
    await page.goto(`http://127.0.0.1:${port}/things-lab.html?mode=${mode}&kind=building`);
    await page.waitForFunction(() => window.thingsLab?.ready(), null, { timeout: 60000 });
    await page.waitForTimeout(mode === '3d' ? 15000 : 600); // software GL draws the 3D map over several frames
    for (const id of ['closeup', 'sheet']) await page.locator('#' + id).screenshot({ path: `test-results/things-lab/${mode}-${id}.png` });
    await page.locator('.stage.map').screenshot({ path: `test-results/things-lab/${mode}-map.png` });
  }
  assert.deepEqual(errors, []);
  console.log('things lab rendered 3d and 2d');
} finally {
  await browser?.close();
  await app?.close();
  await rm(labDir,{recursive:true,force:true});
}
