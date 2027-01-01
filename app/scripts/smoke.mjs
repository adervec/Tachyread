// Boot smoke test: build output actually RUNS. Serves dist via `vite preview`, drives the app in a
// real browser (the machine's installed Chrome/Edge via playwright-core — no browser downloads, so
// this works on GitHub runners too), and fails on ANY console error or uncaught page error.
// Flow: boot → open a dropped .txt → line rows render → play a moment → Help opens → a dropped
// .epub renders its text → a book's own markup does not run. `npm run smoke`.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 4321;
const URL_ = `http://localhost:${PORT}/Tachyread/`;
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Serve the built app (vite preview exits cleanly on SIGTERM/kill).
const server = spawn('npx vite preview --port ' + PORT + ' --strictPort', { cwd: appDir, stdio: 'ignore', shell: true });
const killServer = () => { try { server.kill(); } catch { /* noop */ } };
process.on('exit', killServer);

async function waitFor(url, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Preview server never came up at ${url}`);
}

function fail(msg) { console.error(`SMOKE FAIL: ${msg}`); killServer(); process.exit(1); }

try {
  await waitFor(URL_);
  // Try installed browsers in order; whichever launches first wins.
  let browser = null;
  for (const channel of ['chrome', 'msedge', 'chromium']) {
    try { browser = await chromium.launch({ channel: channel === 'chromium' ? undefined : channel, headless: true }); break; } catch { /* next */ }
  }
  if (!browser) { console.log('SKIP: no installed Chrome/Edge/Chromium available for the smoke test.'); killServer(); process.exit(0); }

  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.addInitScript(() => localStorage.setItem('tachyread-disclaimer-ack', '1'));
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  // House standard: no third-party requests. The core flow (boot, open, play, Help, EPUB) must only
  // ever talk to this site (and adervec.github.io, which serves the shared font.js); opt-in features (Google Fonts, camera models, OCR data) are not exercised.
  const foreign = new Set();
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !['localhost', 'adervec.github.io'].includes(u.hostname)) foreign.add(u.host); });

  await page.goto(URL_, { waitUntil: 'load', timeout: 20000 });
  await page.waitForSelector('.menu-bar', { timeout: 15000 });

  // Open a document via drop, see it render.
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], 'smoke.txt', { type: 'text/plain' }));
    document.querySelector('.app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, Array.from({ length: 60 }, (_, i) => `Smoke test line ${i + 1} with several plain words.`).join('\n'));
  await page.waitForSelector('.line-pane-list .line-row', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // House font: Atkinson Hyperlegible is the default for the UI and for a tab with no font chosen,
  // and its bundled @font-face must actually load (not just be named in the stack).
  const fonts = await page.evaluate(async () => ({
    body: getComputedStyle(document.body).fontFamily,
    lines: getComputedStyle(document.querySelector('.line-pane-list')).fontFamily,
    loaded: (await document.fonts.load("13px 'Atkinson Hyperlegible'")).length,
  }));
  const atk = (f) => /^['"]?Atkinson Hyperlegible/.test(f);
  if (!atk(fonts.body) || !atk(fonts.lines) || !fonts.loaded) fail(`default font is not Atkinson Hyperlegible: ${JSON.stringify(fonts)}`);

  // Play briefly, then Help.
  await page.keyboard.press(' ');
  await page.waitForTimeout(1200);
  await page.keyboard.press(' ');
  // The avatar: on with its key, drawn in the dock, off again.
  await page.keyboard.press('6');
  await page.waitForSelector('.dashboard-pane svg.reader-face, .floating-face svg.reader-face', { timeout: 8000 }).catch(() => fail('the avatar did not appear after pressing 6'));
  await page.keyboard.press('6');
  await page.waitForTimeout(300);
  if (await page.locator('svg.reader-face').count()) fail('the avatar did not go away after pressing 6 again');
  await page.keyboard.press('F1');
  await page.waitForSelector('.help-nav', { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // EPUB opens with its text (regression: 73a238b — every EPUB opened with 0 words).
  const epub = readFileSync(path.join(appDir, 'scripts/fixtures/smoke.epub')).toString('base64');
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'smoke.epub', { type: 'application/epub+zip' }));
    document.querySelector('.app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, epub);
  await page.waitForFunction(() => document.querySelector('.line-pane-list')?.textContent.includes('Epubsmoke'), null, { timeout: 20000 })
    .catch(() => fail('EPUB opened but none of its text rendered (0-word EPUB regression)'));
  await page.keyboard.press('Escape');

  // A book's own markup must never run (house standard 22). probe.epub is smoke.epub plus two
  // pictures whose onload handlers set window.__bookRan: one written plainly, one in a form the
  // regex cleaner lets through (an XML comment that HTML reads as an element, the handler after a
  // "/"). Neither opening the book nor showing its Source view may run them.
  const probe = readFileSync(path.join(appDir, 'scripts/fixtures/probe.epub')).toString('base64');
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'probe.epub', { type: 'application/epub+zip' }));
    document.querySelector('.app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, probe);
  await page.waitForFunction(() => document.querySelector('.line-pane-list')?.textContent.includes('Probeparagraph'), null, { timeout: 20000 })
    .catch(() => fail('the probe EPUB did not open'));
  await page.keyboard.press('Escape');
  await page.locator('.menu-bar').getByText(/Panels/).first().click();
  await page.getByText(/^\W*Source\W*$/).first().click();
  await page.waitForFunction(() => document.querySelector('.source-html')?.textContent.includes('Probeparagraph') && document.querySelectorAll('.source-html img').length >= 2, null, { timeout: 10000 })
    .catch(() => fail('the Source view did not show the probe EPUB with both of its pictures'));
  await page.waitForTimeout(500);
  const ran = await page.evaluate(() => window.__bookRan);
  if (ran) fail(`a book's own markup ran as script (probe ${ran}: 1 = plain handler, 2 = the form the regex cleaner misses)`);

  await browser.close();
  killServer();
  // Benign noise allowlist (none so far — keep strict; add patterns here only with a comment why).
  const real = errors.filter(() => true);
  if (real.length) fail(`${real.length} console/page error(s):\n  ${real.join('\n  ')}`);
  if (foreign.size) fail(`third-party requests during the core flow: ${[...foreign].join(', ')}`);
  console.log('smoke: app boots, opens a document, plays, Help renders, EPUB has text, a book cannot run script — 0 console errors');
} catch (e) {
  fail(e?.message || String(e));
}
