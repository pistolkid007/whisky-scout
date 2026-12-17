// Saves the visible text of each brewery to-go menu page to menus/raw/<id>.txt,
// plus menus/raw/status.json. Read-only: it never clicks, signs in, orders or
// answers an age check or a bot check. A page showing a bot check is recorded
// as "blocked" and its text is not saved.
// Run by .github/workflows/menus.yml. Local run: npm i playwright && node menus/snapshot.mjs
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('./raw/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const PAGES = [
  ['treehouse', 'https://orders.treehousebrew.com/oa/start-order?ml=50c4561a4b52ec164314'],
  ['deciduous', 'https://deciduousbrewingcompany.toast.site/'],
  ['zerogravity', 'https://order.toasttab.com/online/zerogravity'],
  ['foam', 'https://foambrewers.com/menu', { followCans: 12 }],
  ['stark', 'https://order.spoton.com/so-stark-brewing-company-and-restaurant-19563/manchester-nh/6659fcc7a6bab1003fdbc40e'],
  ['lamplighter', 'https://lamplighterbrewing.com/collections/at-the-retail-counter'],
  ['lamplighter-home', 'https://lamplighterbrewing.com/'],
  ['trillium', 'https://order.toasttab.com/online/trillium-brewing-company-fort-point'],
  ['downeast', 'https://order.toasttab.com/online/downeastciderhouse'],
  ['spyglass', 'https://www.spyglassbrewing.com/cans-to-go?v=' + Date.now(), { noJs: true }],
  ['kelsen', 'https://order.toasttab.com/online/kelsen-brewing-44-nashua-road'],
  ['benny', 'https://order.toasttab.com/online/benny-brewing-co-1429-sans-souci-parkway'],
];

const BOT = /verify (that )?you are (a )?human|are you a robot|just a moment\.\.\.|checking your browser|captcha|access denied|request blocked|unusual traffic/i;

async function readPage(ctx, url) {
  const page = await ctx.newPage();
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    // Scroll down in steps so lazy-loaded menu sections render (no clicks).
    for (let i = 0; i < 25 && await page.evaluate(() => typeof window.scrollBy === 'function').catch(() => false); i++) {
      const done = await page.evaluate(() => {
        window.scrollBy(0, window.innerHeight);
        return window.scrollY + window.innerHeight >= document.body.scrollHeight - 5;
      });
      await page.waitForTimeout(400);
      if (done) break;
    }
    await page.waitForTimeout(1500);
    const text = await page.evaluate(() => document.body?.innerText || '');
    const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.href));
    return { http: res?.status() ?? 0, finalUrl: page.url(), text, links };
  } finally {
    await page.close();
  }
}

function save(id, url, r, status) {
  const head = `# ${id}\n# url: ${url}\n# final: ${r?.finalUrl || ''}\n# http: ${r?.http ?? ''}\n# status: ${status}\n# fetched: ${new Date().toISOString()}\n\n`;
  writeFileSync(new URL(`${id}.txt`, OUT), head + (status === 'ok' ? r.text : ''));
}

const browser = await chromium.launch();
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  viewport: { width: 1280, height: 1600 },
  locale: 'en-US',
  timezoneId: 'America/New_York',
});
// Scripts-off context: reads the server HTML as a plain fetch would (no age-page redirect, nothing clicked).
const ctxNoJs = await browser.newContext({ javaScriptEnabled: false, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
const status = { fetched: new Date().toISOString(), pages: {} };

for (const [id, url, opt] of PAGES) {
  let r, st;
  try {
    r = await readPage(opt?.noJs ? ctxNoJs : ctx, url);
    st = BOT.test(r.text.slice(0, 3000)) && r.text.length < 20000 ? 'blocked' : r.text.trim().length < 200 ? 'empty' : r.http >= 400 ? `http ${r.http}` : 'ok';
  } catch (e) {
    st = 'error: ' + String(e.message || e).split('\n')[0].slice(0, 200);
  }
  save(id, url, r, st);
  status.pages[id] = { url, status: st, chars: st === 'ok' ? r.text.length : 0 };
  console.log(id, st, status.pages[id].chars);

  if (opt?.followCans && st === 'ok') {
    const cans = [...new Set(r.links.filter(h => /foambrewers\.com\/cans\/[^/?#]+/.test(h)).map(h => h.split(/[?#]/)[0]))].slice(0, opt.followCans);
    const parts = [];
    for (const c of cans) {
      try {
        const cr = await readPage(ctx, c);
        if (BOT.test(cr.text.slice(0, 3000))) { parts.push(`=== ${c}\n(blocked)`); break; }
        parts.push(`=== ${c}\n${cr.text.slice(0, 4000)}`);
      } catch (e) { parts.push(`=== ${c}\n(error)`); }
    }
    writeFileSync(new URL(`${id}-cans.txt`, OUT), parts.join('\n\n'));
    status.pages[id + '-cans'] = { status: 'ok', count: cans.length };
  }
}

await browser.close();
writeFileSync(new URL('status.json', OUT), JSON.stringify(status, null, 1));
