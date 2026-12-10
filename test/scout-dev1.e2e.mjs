// Whisky Scout 1.6.1-dev1: browser tests (Chromium) with the sync Worker mocked by page.route; no real network.
// Covers Done means 1, 2, 3, 4, 6, 7 of playbook/releases/scout-1.6.1/intake.md (5 = the Worker's own test.mjs).
// Run: node test/scout-dev1.e2e.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(process.env.PW_FROM || "/home/claude/.npm-global/lib/node_modules/@playwright/mcp/");
const { chromium } = require("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKER = "https://whisky-scout-sync.kurt-kuklewicz.workers.dev";
const KEY = "test-sync-key-abc123"; // throwaway test value

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL: " + m); } };

const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0].split("#")[0]);
  const f = path.join(ROOT, u === "/" ? "index.html" : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  const t = f.endsWith(".html") ? "text/html" : f.endsWith(".json") ? "application/json" : "application/octet-stream";
  let body = fs.readFileSync(f);
  if (f.endsWith(".html")) {   // the app's code sits in a { } block, so let/const are private: add a read/write window onto them (test only, not in the file on disk)
    const hook = "\nwindow.__T={get RATE(){return RATE},set RATE(v){RATE=v},get W(){return W},get P(){return P},get KS(){try{return KS}catch(e){}},get KURT(){try{return KURT}catch(e){}},get G(){return G},get BR(){return BR},get MC(){return MC},get DKEYS(){try{return DKEYS}catch(e){}},get VER(){return VER},get mPill(){try{return mPill}catch(e){}},get exportData(){return exportData}};\n";
    body = body.toString("utf8").replace(/\n\}\n<\/script><\/body><\/html>\s*$/, hook + "}\n</script></body></html>");
  }
  r.writeHead(200, { "Content-Type": t }); r.end(body);
}).listen(0);
await new Promise((r) => srv.on("listening", r));
const BASE = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });

// opts: seed {k:v}, worker {status, body, abort, puts:[...statuses]}, claude (pretend claude.ai artifact), clock
async function open(url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  const st = { gets: 0, puts: [], blocked: [], errors: [], putStatuses: (opts.putStatuses || []).slice() };
  page.on("pageerror", (e) => st.errors.push(String(e)));
  await page.addInitScript(({ seed, claude }) => {
    if (!sessionStorage.__seeded) {
      sessionStorage.__seeded = "1";
      localStorage.setItem("ws_settings", JSON.stringify({ onboarded: 1, state: "MA" }));
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }
    if (claude) window.claude = { use: () => null };
  }, { seed: opts.seed || {}, claude: !!opts.claude });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin === WORKER) {
      const m = route.request().method();
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "Retry-After" };
      if (m === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (m === "PUT") {
        st.puts.push({ key: route.request().headers()["x-sync-key"], body: JSON.parse(route.request().postData() || "{}") });
        const s = st.putStatuses.length ? st.putStatuses.shift() : 204;
        return route.fulfill({ status: s, headers: Object.assign({}, cors, s === 429 ? { "Retry-After": "10" } : {}) });
      }
      st.gets++;
      const w = opts.worker || {};
      if (w.abort) return route.abort();
      return route.fulfill({ status: w.status || 200, headers: Object.assign({ "Content-Type": "application/json" }, cors), body: JSON.stringify(w.body === undefined ? {} : w.body) });
    }
    if (u.hostname === "127.0.0.1") return route.continue();
    st.blocked.push(u.href); return route.abort();
  });
  if (opts.clock) await page.clock.install({ time: new Date("2026-12-11T12:00:00") });
  await page.goto(BASE + url);
  await page.waitForFunction(() => typeof go === "function" && window.__T && typeof __T.RATE === "object");
  if (opts.clock) await page.clock.pauseAt(new Date("2026-12-11T12:01:00"));   // frozen: only runFor() moves time
  return { page, ctx, st };
}
const kurtBody = (o = {}) => Object.assign({ updatedAt: "2026-12-11T10:00:00Z", w: { v: 1, smoke: 5, ss: 2, malt: "malt", casks: {}, proof: "cs", likes: { bourbon: 5, islay: 5 }, setMe: {} }, p: { v: 1, jd: 4, sweetTol: 2, body: 4, likes: { ipa: 5 }, setMe: {} }, ratings: {} }, o);
const gift = async (page) => { await page.evaluate(() => go("gift")); await page.waitForTimeout(150); };
const kurtList = (page) => page.evaluate(() => { __T.G.who = "kurt"; __T.G.cat = "either"; __T.G.budget = 100; __T.G.hunt = true; return giftList("either").map((x) => x.b.id); });

// ---------- Done 7: index.html untouched ----------
{
  const idx = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  ok(idx.includes("const VER='1.5.5'"), "7: index.html VER is 1.5.5");
  let diff = "x";
  try { diff = execSync("git diff --name-only main -- index.html", { cwd: ROOT }).toString().trim(); } catch (e) { diff = "err"; }
  ok(diff === "", "7: index.html identical to main (" + diff + ")");
  ok(fs.readFileSync(path.join(ROOT, "dev/index.html"), "utf8").includes("const VER='1.6.1-dev1'"), "dev VER is 1.6.1-dev1");
}

// ---------- Done 1: viewer fetch ----------
{
  const newer = kurtBody({ updatedAt: "2026-12-11T10:00:00Z" });
  let { page, ctx, st } = await open("/dev/index.html", { worker: { body: newer } });
  const before = await kurtList(page);
  ok(before.length > 0, "1: built-in Kurt list not empty");
  await gift(page);
  ok(st.gets === 1, "1: exactly one GET on opening Gift (" + st.gets + ")");
  ok(await page.evaluate(() => __T.KS.updatedAt) === newer.updatedAt, "1: newer fetched Kurt wins");
  const cached = await page.evaluate(() => JSON.parse(localStorage.getItem("ws_kurt")));
  ok(cached && cached.updatedAt === newer.updatedAt && Object.keys(cached).sort().join() === "p,ratings,updatedAt,w", "1: ws_kurt cached with 4 fields");
  await page.click('[data-gw="kurt"]'); await page.click('[data-gw="me"]'); await page.click('[data-gw="kurt"]');
  ok(st.gets === 1, "1: tapping Kurt does not fetch again");
  ok((await kurtList(page)).length > 0, "1: list not empty with fetched Kurt");
  ok(st.errors.length === 0, "1: no page errors " + st.errors);
  // reload: cache used while worker is down
  await ctx.close();

  // stale -> built-in wins
  ({ page, ctx, st } = await open("/dev/index.html", { worker: { body: kurtBody({ updatedAt: "2026-11-01T00:00:00Z" }) } }));
  await gift(page);
  ok(await page.evaluate(() => __T.KS === __T.KURT), "1: stale fetched Kurt ignored, built-in kept");
  ok((await kurtList(page)).length > 0, "1: list not empty (stale)");
  await ctx.close();

  // 500, offline, junk, empty KV
  for (const [name, w] of [["500", { status: 500, body: {} }], ["offline", { abort: true }], ["junk", { body: { nope: 1 } }], ["empty KV", { body: { updatedAt: "", w: null, p: null, ratings: {} } }]]) {
    ({ page, ctx, st } = await open("/dev/index.html", { worker: w }));
    await gift(page);
    ok(await page.evaluate(() => __T.KS === __T.KURT), "1: " + name + " keeps built-in");
    ok((await kurtList(page)).length > 0, "1: " + name + " list not empty");
    ok(await page.evaluate(() => localStorage.getItem("ws_kurt")) === null, "1: " + name + " caches nothing");
    ok(st.errors.length === 0, "1: " + name + " no page errors " + st.errors);
    ok(await page.locator("#giftBox").innerText().then((t) => !/offline|error|failed/i.test(t)), "1: " + name + " shows no error text");
    await ctx.close();
  }

  // cached newer copy used when the Worker is down
  ({ page, ctx, st } = await open("/dev/index.html", { seed: { ws_kurt: JSON.stringify(kurtBody({ updatedAt: "2026-12-12T00:00:00Z" })) }, worker: { abort: true } }));
  await gift(page);
  ok(await page.evaluate(() => __T.KS.updatedAt) === "2026-12-12T00:00:00Z", "1: cached ws_kurt used when offline");
  await ctx.close();

  // claude.ai-like copy: no fetch at all, built-in Kurt
  ({ page, ctx, st } = await open("/dev/index.html", { claude: true, worker: { body: newer } }));
  await gift(page);
  ok(st.gets === 0, "1: claude.ai copy sends no GET (" + st.gets + ")");
  ok((await kurtList(page)).length > 0, "1: claude.ai copy list not empty");
  await ctx.close();
}

// ---------- Done 3: viewer data byte-identical ----------
{
  const rate = { th_x: { s: 4, h: 3.5, bk: "ipa", ts: "2026-12-01T00:00:00Z", n: "x" } };
  const seed = { ws_brate: JSON.stringify(rate), ws_profile: JSON.stringify({ updatedAt: "2026-12-01T00:00:00Z", v: 1, likes: { ipa: 4 }, setMe: {} }), ws_wprofile: JSON.stringify({ updatedAt: "2026-12-01T00:00:00Z", v: 1, likes: { bourbon: 4 }, setMe: {} }) };
  const snap = (page) => page.evaluate(() => ({ ws_brate: localStorage.getItem("ws_brate"), ws_profile: localStorage.getItem("ws_profile"), ws_wprofile: localStorage.getItem("ws_wprofile"), RATE: JSON.stringify(__T.RATE), P: JSON.stringify(__T.P), W: JSON.stringify(__T.W) }));
  let { page, ctx } = await open("/dev/index.html", { seed });
  const baseMe = await page.evaluate(() => { __T.G.who = "me"; __T.G.budget = 100; __T.G.hunt = true; return JSON.stringify(giftList("either").map((x) => [x.b.id, x.mm.m])); });
  const baseKurt = await kurtList(page);
  const top = baseKurt[0];
  await ctx.close();
  // Kurt (fetched) rates the top pick 1 star: it must vanish from Kurt's list only
  ({ page, ctx } = await open("/dev/index.html", { seed, worker: { body: kurtBody({ ratings: { [top]: { s: 1, h: 1, bk: "" } } }) } }));
  const b = await snap(page);
  await page.evaluate(() => go("gift")); await page.waitForTimeout(200);
  await page.click('[data-gw="kurt"]'); await page.waitForTimeout(100);
  const a = await snap(page);
  ok(JSON.stringify(b) === JSON.stringify(a), "3: ws_brate, ws_profile, ws_wprofile, __T.RATE, P, W byte-identical after loading Kurt");
  const kl = await kurtList(page);
  ok(!kl.includes(top), "3: Kurt's own low rating hides the pick in Kurt's list");
  const afterMe = await page.evaluate(() => { __T.G.who = "me"; __T.G.budget = 100; __T.G.hunt = true; return JSON.stringify(giftList("either").map((x) => [x.b.id, x.mm.m])); });
  ok(afterMe === baseMe, "3: viewer's own Gift list unchanged by Kurt's data");
  ok(await page.evaluate((t) => !!giftList("either").find((x) => x.b.id === t), top), "3: viewer's list still has the pick Kurt rated low");
  await ctx.close();
}

// ---------- Done 4: slider ----------
{
  let { page, ctx } = await open("/dev/index.html");
  const id = await page.evaluate(() => __T.BR[0].id);
  // render the card directly through rateRow into a host div: same markup and binder the app uses
  await page.evaluate((i) => { const b = __T.BR.find((x) => x.id === i); document.body.insertAdjacentHTML("beforeend", '<div id="rt" style="position:fixed;top:0;left:0;right:0;background:#000;z-index:99">' + rateRow(b) + "</div>"); bindRate(b); window.__b = b; }, id);
  const at = await page.evaluate(() => { const e = document.getElementById("stars"); return { type: e.type, min: e.min, max: e.max, step: e.step }; });
  ok(at.type === "range" && at.min === "0.5" && at.max === "5" && at.step === "0.5", "4: range 0.5..5 step 0.5 " + JSON.stringify(at));
  ok(await page.locator("#starVal").innerText() === "Not rated", "4: unrated label");
  ok(await page.evaluate(() => Object.keys(__T.RATE).length) === 0, "4: nothing saved by showing the slider");
  await page.locator("#stars").fill("3.5");
  ok(await page.evaluate((i) => __T.RATE[i] && __T.RATE[i].s === 4 && __T.RATE[i].h === 3.5, id), "4: 3.5 saved as s:4, h:3.5");
  await page.evaluate((i) => { document.getElementById("rt").remove(); document.body.insertAdjacentHTML("beforeend", '<div id="rt">' + rateRow(__b) + "</div>"); bindRate(__b); }, id);
  ok(await page.locator("#starVal").innerText() === "3.5★", "4: saved value shown beside slider");
  ok(await page.locator("#rt").innerText().then((t) => t.includes("You gave it 3.5★")), "4: heading shows 3.5");
  await page.evaluate(() => { const e = document.getElementById("stars"); e.value = "4.5"; e.dispatchEvent(new Event("input")); });
  ok(await page.locator("#starVal").innerText() === "4.5★", "4: label follows input before release");
  ok(await page.evaluate((i) => __T.RATE[i].h === 3.5, id), "4: drag (input) alone does not save");
  await page.evaluate(() => document.getElementById("stars").dispatchEvent(new Event("change")));
  const rec = await page.evaluate((i) => JSON.parse(localStorage.getItem("ws_brate"))[i], id);
  ok(rec.s === 5 && rec.h === 4.5, "4: 4.5 stored s:5, h:4.5");
  // rounding table
  const tbl = await page.evaluate((i) => [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((h) => { rateBeer(__b, h); return __T.RATE[i].s; }), id);
  ok(JSON.stringify(tbl) === "[1,1,2,2,3,3,4,4,5,5]", "4: s = max(1, round(h)) " + tbl);
  // keyboard: arrow adds a step
  // match and learned read h
  const m = await page.evaluate(() => { const A = {}; for (const [s, h] of [[1, 0.5], [5, 4.5], [4, 4], [3, 2.5]]) { __T.RATE.zz = { s, h, bk: "ipa" }; __T.MC.clear(); A[h] = match({ id: "zz" }).m; } return A; });
  ok(m[4.5] === 85 && m[4] === 75 && m[2.5] === 45, "4: match interpolates from h " + JSON.stringify(m));
  const L = await page.evaluate(() => [learnedFrom({ a: { s: 5, h: 4.5, bk: "ipa" } }, "ipa"), learnedFrom({ a: { s: 5, bk: "ipa" } }, "ipa"), wlearnedFrom({ a: { s: 5, h: 4.5, wb: ["bourbon"] } }, "bourbon")]);
  ok(Math.abs(L[0] - 0.1875) < 1e-9 && Math.abs(L[1] - 0.25) < 1e-9 && Math.abs(L[2] - 0.1875) < 1e-9, "4: learned/wlearned use exact h " + L);
  // hide rule: h=1.5 (s=2) hidden, h=2.5 (s=3) not
  const hid = await page.evaluate(() => { __T.G.who = "me"; __T.G.budget = 100; __T.G.hunt = true; const id = giftList("either")[0].b.id; const out = []; for (const h of [1.5, 2, 2.5]) { __T.RATE = { [id]: { s: Math.max(1, Math.round(h)), h, bk: "" } }; out.push(!!giftList("either").find((x) => x.b.id === id)); } return out; });
  ok(JSON.stringify(hid) === "[false,false,true]", "4: rated <= 2 hidden, 2.5 shown " + hid);
  await ctx.close();

  // 1.5.5 page reads a half-star record and shows a Match %
  const rate = { [id]: { s: 5, h: 4.5, bk: "ipa", ts: "2026-12-10T00:00:00Z", n: "x" } };
  ({ page, ctx } = await open("/index.html", { seed: { ws_brate: JSON.stringify(rate) } }));
  ok(await page.evaluate(() => __T.VER) === "1.5.5", "4: old page is 1.5.5");
  const old = await page.evaluate((i) => { const b = __T.BR.find((x) => x.id === i); __T.MC.clear(); const m = match(b); return { m: m.m, pill: __T.mPill(b), why: m.why }; }, id);
  ok(typeof old.m === "number" && old.m === 95 && /Match/.test(old.pill) && /\d/.test(old.pill) && !/Match —/.test(old.pill), "4: 1.5.5 shows a Match % for {s:5,h:4.5}: " + JSON.stringify(old));
  await ctx.close();
}

// ---------- Done 2: sender ----------
{
  const tick = async (page, ms) => { await page.clock.runFor(ms); await page.waitForTimeout(150); };
  const rate = (page, h) => page.evaluate((h) => { rateBeer(__T.BR[0], h); }, h);
  // no key: 0 PUT
  let { page, ctx, st } = await open("/dev/index.html", { clock: true });
  await rate(page, 4); await page.evaluate(() => saveProfile()); await tick(page, 20000);
  ok(st.puts.length === 0, "2: no key = 0 PUT (" + st.puts.length + ")");
  await ctx.close();
  // claude.ai-like copy with a key: 0 PUT
  ({ page, ctx, st } = await open("/dev/index.html", { clock: true, claude: true, seed: { ws_synckey: KEY } }));
  await rate(page, 4); await tick(page, 20000);
  ok(st.puts.length === 0, "2: claude.ai copy = 0 PUT");
  await ctx.close();
  // key: three quick changes -> one PUT 5 s after the last
  ({ page, ctx, st } = await open("/dev/index.html", { clock: true, seed: { ws_synckey: KEY } }));
  await rate(page, 3); await tick(page, 2000); await rate(page, 3.5); await tick(page, 2000); await rate(page, 4.5);
  await tick(page, 4900);
  ok(st.puts.length === 0, "2: no PUT before 5 s after the last change");
  await tick(page, 200);
  ok(st.puts.length === 1, "2: one PUT after 5 s (" + st.puts.length + ")");
  const put = st.puts[0];
  ok(put && put.key === KEY, "2: PUT carries X-Sync-Key");
  ok(put && Object.keys(put.body).sort().join() === "p,ratings,updatedAt,w", "2: PUT body has exactly 4 fields");
  ok(put && Object.values(put.body.ratings)[0].h === 4.5 && Object.values(put.body.ratings)[0].s === 5, "2: PUT carries s and h");
  ok(put && !JSON.stringify(put.body).includes('"n"') && !JSON.stringify(put.body).includes('"ts"'), "2: no names or timestamps in ratings");
  const cnt = await page.evaluate(() => JSON.parse(localStorage.getItem("ws_synccount")));
  ok(cnt && cnt.n === 1, "2: ws_synccount = 1");
  await page.evaluate(() => syncSoon()); await tick(page, 6000);
  ok(st.puts.length === 1, "2: unchanged payload sends nothing");
  await ctx.close();
  // 429 then retry
  ({ page, ctx, st } = await open("/dev/index.html", { clock: true, seed: { ws_synckey: KEY }, putStatuses: [429, 204] }));
  await rate(page, 2); await tick(page, 5100);
  ok(st.puts.length === 1, "2: first PUT answered 429");
  await tick(page, 9000);
  ok(st.puts.length === 1, "2: no retry before Retry-After");
  await tick(page, 4000);
  ok(st.puts.length === 2, "2: re-armed PUT after Retry-After (" + st.puts.length + ")");
  const c2 = await page.evaluate(() => JSON.parse(localStorage.getItem("ws_synccount")));
  ok(c2 && c2.n === 1, "2: a 429 does not use up the daily cap (" + JSON.stringify(c2) + ")");
  await ctx.close();
  // 20 per day cap
  const d = new Date("2026-12-11T12:00:00"), day = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  ({ page, ctx, st } = await open("/dev/index.html", { clock: true, seed: { ws_synckey: KEY, ws_synccount: JSON.stringify({ d: day, n: 20 }) } }));
  await rate(page, 4); await tick(page, 20000);
  ok(st.puts.length === 0, "2: 20/day cap stops the sender");
  await ctx.close();
  // cap resets on a new day
  ({ page, ctx, st } = await open("/dev/index.html", { clock: true, seed: { ws_synckey: KEY, ws_synccount: JSON.stringify({ d: "2026-12-10", n: 20 }) } }));
  await rate(page, 4); await tick(page, 6000);
  ok(st.puts.length === 1, "2: cap is per local day");
  await ctx.close();
}

// ---------- Done 6: #k= ----------
{
  const { page, ctx, st } = await open("/dev/index.html#k=abc");
  ok(await page.evaluate(() => localStorage.getItem("ws_synckey")) === "abc", "6: key saved to ws_synckey");
  ok(await page.evaluate(() => location.hash) === "" && !page.url().includes("k="), "6: hash removed from the address (" + page.url() + ")");
  ok(await page.evaluate(() => !__T.DKEYS.some((k) => ["ws_synckey", "ws_kurt", "ws_synccount"].includes(k))), "6: sync keys not in DKEYS");
  await page.evaluate(() => { localStorage.setItem("ws_kurt", "{}"); localStorage.setItem("ws_synccount", "{}"); });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => __T.exportData())]);
  const txt = fs.readFileSync(await dl.path(), "utf8");
  ok(!txt.includes("abc") && !txt.includes("ws_synckey") && !txt.includes("ws_kurt") && !txt.includes("ws_synccount"), "6: export holds none of the sync keys");
  ok(JSON.parse(txt).app === "whisky-scout", "6: export is a normal backup");
  ok(st.blocked.length === 0 || st.blocked.every((u) => !/workers\.dev/.test(u)), "6: nothing else reached the Worker host");
  await ctx.close();
  // a normal URL without a key leaves ws_synckey unset; junk hash ignored
  const r = await open("/dev/index.html#k=bad key!");
  ok(await r.page.evaluate(() => localStorage.getItem("ws_synckey")) === null, "6: malformed hash ignored");
  await r.ctx.close();
}

await browser.close(); srv.close();
console.log(`scout dev1 e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
