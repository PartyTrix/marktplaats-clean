// Smoke test: open a live Marktplaats search as an iPhone with the userscript
// injected and report what it hid. Needs Node + Playwright (Chromium).
//   node test/smoke.js [search-url] [screenshot.png]
// Notes: hits the real site (one page load), so results change every run.
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const url = process.argv[2] || 'https://www.marktplaats.nl/q/fiets/';
const shot = process.argv[3] || '';
const script = fs.readFileSync(path.join(__dirname, '..', 'marktplaats-clean.user.js'), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'nl-NL' });
  await ctx.addInitScript(script);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // cookie wall (consent iframe or banner): accept if it shows up
  for (let i = 0; i < 10; i++) {
    let clicked = false;
    for (const f of page.frames()) {
      const b = f.locator('button:has-text("Accepteren"), button:has-text("Akkoord"), button[title*="ccept"]').first();
      if (await b.count().catch(() => 0)) { await b.click({ timeout: 2000 }).catch(() => {}); clicked = true; break; }
    }
    if (clicked) break;
    await page.waitForTimeout(500);
  }
  await page.waitForLoadState('load').catch(() => {});
  await page.waitForTimeout(2500);

  const res = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.hz-Listing')].map((li) => {
      const a = [...li.querySelectorAll('a[href]')].map((x) => x.getAttribute('href')).find((h) => /\/[am]\d{5,}/.test(h)) || '';
      const id = (a.match(/\/([am]\d{5,})/) || [])[1];
      const title = (li.querySelector('[class*="ListingTitle_"]') || {}).textContent || '';
      const seller = (li.querySelector('.hz-Listing-seller-name-new') || {}).textContent || '';
      const prio = [...li.querySelectorAll('[class*="Listing-priority"]')].map((e) => e.textContent).join(' ').trim();
      return { why: li.getAttribute('data-mpc-hide') || '', id, visible: getComputedStyle(li).display !== 'none', title: title.slice(0, 40), seller: seller.slice(0, 22), prio, button: !!li.querySelector(':scope > .mpc-block') };
    });
    const fab = document.getElementById('mpc-fab');
    const banners = [...document.querySelectorAll('#adsense-container, [id^="banner-"], .hz-Banner')].filter((e) => getComputedStyle(e).display !== 'none').length;
    return { items, fab: fab && fab.textContent, banners };
  });

  const vis = res.items.filter((i) => i.visible);
  console.log(`listings: ${res.items.length}, hidden: ${res.items.length - vis.length}, visible: ${vis.length}, badge: ${res.fab}, banners still shown: ${res.banners}`);
  for (const i of res.items) console.log(`${i.visible ? 'SHOW' : 'hide'} ${i.button ? 'B' : ' '} ${String(i.id).padEnd(12)} ${i.seller.padEnd(22)} ${i.title.padEnd(40)} ${i.why}`);
  if (errors.length) console.log('page errors:', errors.slice(0, 5));
  if (shot) await page.screenshot({ path: shot, fullPage: false });
  await browser.close();
})();
