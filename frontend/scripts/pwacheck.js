/**
 * PWA checks for the DocuTrust frontend: manifest, icons, service worker and
 * the offline path an installed app actually takes.
 *
 * Prerequisites:
 *   npm run build
 *   npx serve -s build -l 4173     (or any static host; SW needs localhost or HTTPS)
 *
 * Run:
 *   npm run pwa
 *   SMOKE_URL=http://localhost:3000 npm run pwa   # dev server (no SW in dev)
 *
 * Exits 1 if any check fails, 2 on crash.
 */
const puppeteer = require('puppeteer-core');

const URL = process.env.SMOKE_URL || 'http://localhost:4173/';
const CHROME =
  process.env.CHROME_PATH ||
  [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => {
    try {
      require('fs').accessSync(p);
      return true;
    } catch (e) {
      return false;
    }
  });

const results = [];
const errors = [];
const check = (name, cond, detail = '') => results.push({ name, pass: !!cond, detail });

(async () => {
  if (!CHROME) throw new Error('Chrome/Edge not found — set CHROME_PATH');

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu'],
    defaultViewport: { width: 480, height: 900 }, // phone-sized, like an installed app
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 });

  // --- manifest + icons ---
  const head = await page.evaluate(async () => {
    const man = document.querySelector('link[rel="manifest"]');
    const icons = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map((l) => l.href);
    let manifest = null;
    if (man) {
      try {
        manifest = await (await fetch(man.href)).json();
      } catch (e) {
        manifest = { error: e.message };
      }
    }
    const iconStatus = {};
    if (manifest && manifest.icons) {
      for (const ic of manifest.icons) {
        const url = new URL(ic.src, man.href).href;
        iconStatus[ic.src] = (await fetch(url)).status;
      }
    }
    return {
      manifestHref: man && man.href,
      manifest,
      icons,
      iconStatus,
      theme: document.querySelector('meta[name="theme-color"]')?.content,
    };
  });

  check('manifest linked', !!head.manifestHref, head.manifestHref);
  check('manifest parses', !!head.manifest && !head.manifest.error, JSON.stringify(head.manifest && head.manifest.error));
  check('manifest name', (head.manifest?.name || '').includes('DocuTrust'), head.manifest?.name);
  check('display standalone', head.manifest?.display === 'standalone', head.manifest?.display);
  check('3 icons declared', head.manifest?.icons?.length === 3, String(head.manifest?.icons?.length));
  check('icons serve 200', Object.values(head.iconStatus).every((s) => s === 200), JSON.stringify(head.iconStatus));
  check('maskable icon declared', head.manifest?.icons?.some((i) => i.purpose === 'maskable'));
  check('apple-touch-icon present', head.icons.some((h) => h.includes('apple-touch-icon')), head.icons.join(', '));
  check('theme-color charcoal', head.theme === '#141416', String(head.theme));

  // --- service worker ---
  await page.evaluate(() => navigator.serviceWorker.ready);
  const sw = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    return regs.map((r) => ({ scope: r.scope, state: r.active && r.active.state }));
  });
  check('service worker registered', sw.length > 0, JSON.stringify(sw));
  check('service worker active', sw.some((s) => s.state === 'activated'), JSON.stringify(sw));
  check('page controlled by SW', await page.evaluate(() => !!navigator.serviceWorker.controller));

  // let the shell finish caching
  await new Promise((r) => setTimeout(r, 1500));

  // --- offline: the app must open and work with no network ---
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 2500));
  const offline = await page.evaluate(() => ({
    header: document.querySelector('.header-title')?.textContent || '',
    tabs: document.querySelectorAll('.app-tab').length,
  }));
  check('offline: app shell renders', offline.header.includes('DocuTrust'), offline.header);
  check('offline: tabs render', offline.tabs === 4, String(offline.tabs));

  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.app-tab')].find((t) => t.textContent.includes('Review workspace'));
    if (tab) tab.click();
  });
  await new Promise((r) => setTimeout(r, 600));
  const runBtn = await page.$('.analyze-btn');
  check('offline: upload screen reachable', !!runBtn);
  if (runBtn) {
    await page.click('.analyze-btn');
    const got = await page
      .waitForSelector('.finding-card', { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    check('offline: fixture analysis runs', got);
  }

  // --- installed-app shortcuts deep-link via ?tab= ---
  await page.setOfflineMode(false);
  await page.goto(`${URL}?tab=rules`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 800));
  const deep = await page.evaluate(() => document.querySelector('.app-tab.active')?.textContent || '');
  check('shortcut deep-links to tab', deep.includes('Rules'), deep);

  await browser.close();

  let failed = 0;
  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    if (!r.pass) failed++;
  }
  console.log(errors.length ? `\nRUNTIME ERRORS:\n  ${errors.join('\n  ')}` : '\nNo runtime errors.');
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('PWA CHECK CRASHED:', e.message);
  if (errors.length) console.error('ERRORS SEEN:\n  ' + errors.join('\n  '));
  process.exit(2);
});
