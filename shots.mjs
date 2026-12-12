// Render the three dossier screenshots from the built output with a headless Chromium.
//   node shots.mjs   (expects out/ to exist; writes screenshots/board|detail|filtered.png)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const require = createRequire('/home/hatch/workspace/tools/game-engine/');
const { chromium } = require('playwright-core');
const here = new URL('.', import.meta.url).pathname;
const PORT = 8931;

const board = JSON.parse(readFileSync(join(here, 'out/board.json'), 'utf8'));
const topSlug = board.rows[0].slug;

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: join(here, 'out'),
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1200));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const base = `http://127.0.0.1:${PORT}/dashboard/index.html`;

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForSelector('tbody tr');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(here, 'screenshots/board.png') });

  await page.setViewportSize({ width: 1440, height: 1150 });
  await page.goto(`${base}?view=detail&slug=${encodeURIComponent(topSlug)}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.detail');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(here, 'screenshots/detail.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // filtered view = FARM verdicts on Base, re-sorted by farm net per hour: different rows,
  // different order, both dropdowns and the sort arrow visible (filter + sort proof)
  await page.goto(`${base}?verdict=FARM&chain=Base&sort=net&dir=-1`, { waitUntil: 'networkidle' });
  await page.waitForSelector('tbody tr');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(here, 'screenshots/filtered.png') });

  // fourth shot: the set-aside lane — every pre-token protocol not ranked, reason printed
  await page.goto(`${base}?lane=aside`, { waitUntil: 'networkidle' });
  await page.waitForSelector('tbody tr');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(here, 'screenshots/lanes.png') });
  console.log('screenshots written for top slug', topSlug);
} finally {
  await browser.close();
  server.kill();
}
