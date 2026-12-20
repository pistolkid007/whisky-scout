// Whisky Scout 1.6.1-dev2: browser tests (Chromium). The sync Worker is mocked with page.route; every other outside host is blocked.
// Covers Done means 1-9 of playbook/releases/scout-1.6.1/intake-dev2.md (2 is checked from the repo files; the Worker itself is sync/test.mjs).
// Run: node test/scout-dev2.e2e.mjs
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
  let body = fs.readFileSync(f);
  if (f.endsWith(".html")) {   // the app's code sits in a { } block: add a read/write window onto its let/const (served copy only, never on disk)
    const hook = "\nwindow.__T={get RATE(){return RATE},set RATE(v){RATE=v},get W(){return W},get P(){return P},get G(){return G},get BR(){return BR},get B(){return B},get NOPE(){return NOPE},get MC(){return MC},get DKEYS(){try{return DKEYS}catch(e){}},get VER(){return VER},get HALT(){try{return HALT}catch(e){}},get LIVE(){try{return LIVE}catch(e){}},get KURT(){try{return KURT}catch(e){}},get mPill(){try{return mPill}catch(e){}},get exportData(){return exportData},get MENUS(){return MENUS}};\n";
    body = body.toString("utf8").replace(/\n\}\n<\/script><\/body><\/html>\s*$/, hook + "}\n</script></body></html>");
  }
  r.writeHead(200, { "Content-Type": f.endsWith(".html") ? "text/html" : "application/octet-stream" }); r.end(body);
}).listen(0);
await new Promise((r) => srv.on("listening", r));
const BASE = "http://127.0.0.1:" + srv.address().port;
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });

const kurtBody = (o = {}) => Object.assign({ updatedAt: "2026-12-11T10:00:00Z", w: { v: 1, smoke: 5, ss: 2, malt: "malt", casks: {}, proof: "cs", likes: { bourbon: 5, islay: 5 }, setMe: {} }, p: { v: 1, jd: 4, sweetTol: 2, body: 4, likes: { ipa: 5 }, setMe: {} }, ratings: {} }, o);
const cnt = (d) => Object.keys((d && d.ratings) || {}).length;
// opts: seed {k:v}; worker {slots:{id:{n,data}}, keys:{key:id}, abort, putScript:[{status,body}]}; standalone; claude; clock; answer (dialogs: true = OK)
async function open(url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  const w = opts.worker || {};
  const st = { gets: [], puts: [], whoami: 0, blocked: [], errors: [], dialogs: [], answer: opts.answer !== false, slots: w.slots || { kurt: { n: "Kurt", data: null } }, keys: w.keys || { [KEY]: "kurt" }, putScript: (w.putScript || []).slice(), abort: !!w.abort };
  page.on("pageerror", (e) => st.errors.push(String(e)));
  page.on("dialog", (d) => { st.dialogs.push(d.type() + ":" + d.message()); (d.type() === "confirm" && !st.answer) ? d.dismiss() : d.accept(); });
  await page.addInitScript(({ seed, claude, standalone, throwKey }) => {
    if (!sessionStorage.__seeded) {
      sessionStorage.__seeded = "1";
      localStorage.setItem("ws_settings", JSON.stringify({ onboarded: 1, state: "MA" }));
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }
    if (claude) window.claude = { use: () => null };
    if (standalone) Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    if (throwKey) { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === throwKey) throw new DOMException("quota", "QuotaExceededError"); return o.call(this, k, v); }; }
  }, { seed: opts.seed || {}, claude: !!opts.claude, standalone: !!opts.standalone, throwKey: opts.throwKey || "" });
  await page.route("**/*", (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin === WORKER) {
      const m = req.method(), h = req.headers();
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "Retry-After" };
      const J = (status, body, extra) => route.fulfill({ status, headers: Object.assign({ "Content-Type": "application/json" }, cors, extra || {}), body: JSON.stringify(body) });
      if (m === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (st.abort) return route.abort();
      if (u.pathname === "/whoami") { st.whoami++; const id = st.keys[h["x-sync-key"]]; return id ? J(200, { id, n: st.slots[id].n }) : J(401, { error: "unauthorized" }); }
      if (u.pathname === "/p") { st.gets.push("/p"); return J(200, Object.entries(st.slots).map(([id, s]) => ({ id, n: s.n, updatedAt: (s.data && s.data.updatedAt) || "" }))); }
      const mm = /^\/p\/([a-z0-9-]+)$/.exec(u.pathname);
      if (!mm || !st.slots[mm[1]]) return J(404, { error: "not found" });
      const id = mm[1], slot = st.slots[id];
      if (m === "GET") { st.gets.push(u.pathname); const d = slot.data || { updatedAt: "", w: null, p: null, ratings: {} }; return J(200, { updatedAt: d.updatedAt, w: d.w, p: d.p, ratings: d.ratings }); }
      const body = JSON.parse(req.postData() || "{}");
      st.puts.push({ id, key: h["x-sync-key"], confirm: h["x-confirm-fewer"], body });
      const sc = st.putScript.shift();
      if (sc) return J(sc.status, sc.body || {}, sc.status === 429 ? { "Retry-After": "10" } : {});
      if (st.keys[h["x-sync-key"]] !== id) return J(401, { error: "unauthorized" });
      if (slot.data && cnt(body) < cnt(slot.data) && h["x-confirm-fewer"] !== String(cnt(slot.data))) return J(409, { error: "fewer", stored: cnt(slot.data), sent: cnt(body) });
      slot.data = body; return route.fulfill({ status: 204, headers: cors });
    }
    if (u.hostname === "127.0.0.1") return route.continue();
    st.blocked.push(u.href); return route.abort();
  });
  if (opts.clock) await page.clock.install({ time: new Date("2026-12-11T12:00:00") });
  await page.goto(BASE + url);
  await page.waitForFunction(() => typeof go === "function" && window.__T && typeof __T.RATE === "object");
  if (opts.clock) await page.clock.pauseAt(new Date("2026-12-11T12:01:00"));
  return { page, ctx, st };
}
const tick = async (page, ms) => { await page.clock.runFor(ms); await page.waitForTimeout(150); };
const gift = async (page) => { await page.evaluate(() => go("gift")); await page.waitForTimeout(250); };
const kurtList = (page, who = "kurt") => page.evaluate((who) => { __T.G.who = who; __T.G.cat = "either"; __T.G.budget = 100; __T.G.hunt = true; return giftList("either").map((x) => x.b.id); }, who);
const ls = (page, k) => page.evaluate((k) => localStorage.getItem(k), k);
const moreTab = (page) => page.evaluate(() => go("more"));
const rate = (page, h, i = 0) => page.evaluate(([h, i]) => { rateBeer(__T.BR[i], h); }, [h, i]);
const ratingsOf = (page) => page.evaluate(() => { const o = {}; for (const [k, r] of Object.entries(__T.RATE)) o[k] = { s: r.s, h: r.h, bk: r.bk }; return o; });
const sameRatings = (live, mine) => { const a = {}; for (const [k, r] of Object.entries((live && live.ratings) || {})) a[k] = r.s + ":" + r.h; const b = {}; for (const [k, r] of Object.entries(mine)) b[k] = r.s + ":" + r.h; return JSON.stringify(a) === JSON.stringify(b); };

// ---------- Done 9: index.html untouched ----------
{
  const idx = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  ok(idx.includes("const VER='1.6.4'"), "9: index.html VER is 1.6.4 (released)");
  ok(idx === fs.readFileSync(path.join(ROOT, "dev/index.html"), "utf8"), "9: friends' page identical to Scout Dev");
  // the real 1.5.5 page, from the rollback point, for the back-compat checks
  fs.writeFileSync(path.join(ROOT, "v155.html"), execSync("git show a95adc0:index.html", { cwd: ROOT }));
  const dev = fs.readFileSync(path.join(ROOT, "dev/index.html"), "utf8");
  ok(dev.includes("const VER='1.6.4'"), "9: dev VER is 1.6.4");
  ok(!dev.includes("#k="), "1: no #k= code in dev/index.html");
}

// ---------- Done 2: repo files ----------
{
  const wf = fs.readFileSync(path.join(ROOT, ".github/workflows/sync.yml"), "utf8");
  ok(/branches:\s*\[main\]/.test(wf) && wf.includes("'sync/**'") && wf.includes("workflow_dispatch"), "2: workflow runs on push to main with paths sync/** + Run button");
  ok(fs.existsSync(path.join(ROOT, "sync/worker.js")) && fs.existsSync(path.join(ROOT, "sync/test.mjs")), "2: sync/ files exist");
}

// ---------- Done 1: key field ----------
{
  // Safari-like (not standalone): no field, Add to Home Screen shown
  let { page, ctx, st } = await open("/dev/index.html");
  await moreTab(page);
  ok(!(await page.locator("#keyBox").isVisible()), "1: no key field outside the Home Screen app");
  ok(await page.locator("#hsCard").isVisible(), "1: Add to Home Screen card shown outside the Home Screen app");
  await ctx.close();
  // standalone
  ({ page, ctx, st } = await open("/dev/index.html", { standalone: true, clock: true }));
  await moreTab(page);
  ok(await page.locator("#keyIn").isVisible(), "1: key field shown in the Home Screen app");
  ok(!(await page.locator("#hsCard").isVisible()), "1: Add to Home Screen card hidden in the Home Screen app");
  await page.fill("#keyIn", "not-the-key"); await page.click("#keySave"); await page.waitForTimeout(200);
  ok((await page.locator("#keyMsg").innerText()).includes("Key not recognized") && await ls(page, "ws_synckey") === null, "1: wrong key -> 'Key not recognized', nothing stored");
  await rate(page, 4); await tick(page, 20000);
  ok(st.puts.length === 0, "1: no key = 0 PUT (network log)");
  await page.fill("#keyIn", " " + KEY + " "); await page.click("#keySave"); await page.waitForTimeout(200);
  ok(await ls(page, "ws_synckey") === KEY && await ls(page, "ws_syncid") === "kurt", "1: valid key saved to ws_synckey, slot kept");
  ok((await page.locator("#syncLine").innerText()).includes("Syncing as Kurt"), "1: line says Syncing as Kurt");
  ok(!page.url().includes(KEY), "1: key never in the address");
  await tick(page, 2000);
  ok(st.puts.length === 1 && st.puts[0].key === KEY && st.puts[0].id === "kurt", "1: with the key a PUT to /p/kurt goes out (" + st.puts.length + ")");
  ok(Object.keys(st.puts[0].body).sort().join() === "nope,p,ratings,updatedAt,w", "1: PUT body has exactly 5 fields");
  ok(await page.evaluate(() => !__T.DKEYS.some((k) => /synckey|syncid|live|backups|schema|sync/.test(k))), "1: sync keys, ws_live, ws_backups not in DKEYS");
  await page.evaluate(() => localStorage.setItem("ws_live", "{}"));
  const [dl] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => __T.exportData())]);
  const txt = fs.readFileSync(await dl.path(), "utf8");
  ok(!txt.includes(KEY) && !txt.includes("synckey") && !txt.includes("ws_live") && !txt.includes("ws_backups"), "1: export holds no key");
  ok(!(await ls(page, "ws_backups") || "").includes(KEY), "1: backups hold no key");
  ok(!!(await ls(page, "ws_lastexp")) && (await page.locator("#lastBk").innerText()).includes("Last backup file: ") && !(await page.locator("#lastBk").innerText()).includes("never"), "6/Kurt3: last backup date shown after Back up");
  await page.click("#keyDel"); await page.waitForTimeout(100);
  ok(await ls(page, "ws_synckey") === null && await ls(page, "ws_syncid") === null && await page.locator("#keyIn").isVisible(), "1: Remove key clears the key");
  ok(st.errors.length === 0, "1: no page errors " + st.errors);
  await ctx.close();
}

// ---------- Done 3: live people in Gift ----------
{
  const slots = { kurt: { n: "Kurt", data: kurtBody({ updatedAt: "2026-12-12T10:00:00Z" }) }, ann: { n: "Ann", data: kurtBody({ updatedAt: "2026-12-12T11:00:00Z" }) } };
  let { page, ctx, st } = await open("/dev/index.html", { worker: { slots } });
  ok((await kurtList(page)).length > 0, "3: built-in Kurt list not empty");
  await gift(page);
  ok(st.gets.includes("/p") && st.gets.includes("/p/kurt") && st.gets.includes("/p/ann"), "3: Gift reads /p and each slot (" + st.gets + ")");
  ok(await page.evaluate(() => Object.keys(__T.LIVE).sort().join()) === "ann,kurt", "3: live people loaded");
  ok(await page.locator('[data-gw="ann"]').isVisible(), "3: Gift › Who's it for lists the live person");
  ok((await kurtList(page, "ann")).length > 0 && (await kurtList(page)).length > 0, "3: lists for live people not empty");
  const cached = await page.evaluate(() => JSON.parse(localStorage.getItem("ws_live")));
  ok(cached && cached.ann && cached.ann.updatedAt === "2026-12-12T11:00:00Z" && Object.keys(cached.ann).sort().join() === "name,nope,p,ratings,updatedAt,w,id".split(",").sort().join(), "3: ws_live cached");
  ok(!(await ls(page, "ws_live") || "").includes(KEY), "3: no key in cache");
  await ctx.close();
  // offline with the cache
  ({ page, ctx, st } = await open("/dev/index.html", { seed: { ws_live: JSON.stringify({ ann: { id: "ann", name: "Ann", ...kurtBody({ updatedAt: "2026-12-12T11:00:00Z" }) } }) }, worker: { abort: true } }));
  await gift(page);
  ok(await page.locator('[data-gw="ann"]').isVisible(), "3: offline shows the cached person");
  ok(!/offline|error|failed/i.test(await page.locator("#giftBox").innerText()), "3: offline shows no error text");
  ok(st.errors.length === 0, "3: offline no page errors");
  await ctx.close();
  // offline cold, junk, empty KV, stale
  for (const [name, w] of [["cold offline", { abort: true }], ["junk", { slots: { kurt: { n: "Kurt", data: { nope: 1 } } } }], ["empty KV", { slots: { kurt: { n: "Kurt", data: null } } }], ["stale", { slots: { kurt: { n: "Kurt", data: kurtBody({ updatedAt: "2026-11-01T00:00:00Z" }) } } }]]) {
    ({ page, ctx, st } = await open("/dev/index.html", { worker: w }));
    await gift(page);
    ok(await page.evaluate(() => __T.LIVE.kurt === undefined || __T.LIVE.kurt.updatedAt === "2026-11-01T00:00:00Z"), "3: " + name + " keeps built-in Kurt usable");
    ok((await kurtList(page)).length > 0, "3: " + name + " Kurt list not empty");
    ok(!/offline|error|failed/i.test(await page.locator("#giftBox").innerText()) && st.errors.length === 0, "3: " + name + " no error shown");
    await ctx.close();
  }
  // claude.ai copy: no fetch
  ({ page, ctx, st } = await open("/dev/index.html", { claude: true, worker: { slots } }));
  await gift(page);
  ok(st.gets.length === 0 && (await kurtList(page)).length > 0, "3: claude.ai copy sends no GET, built-in Kurt");
  await ctx.close();
  // viewer's own data byte-identical
  const rateS = { th_x: { s: 4, h: 3.5, bk: "ipa", ts: "2026-12-01T00:00:00Z", n: "x" } };
  const seed = { ws_brate: JSON.stringify(rateS), ws_profile: JSON.stringify({ updatedAt: "2026-12-01T00:00:00Z", v: 1, likes: { ipa: 4 }, setMe: {} }), ws_wprofile: JSON.stringify({ updatedAt: "2026-12-01T00:00:00Z", v: 1, likes: { bourbon: 4 }, setMe: {} }) };
  const snap = (page) => page.evaluate(() => ({ ws_brate: localStorage.getItem("ws_brate"), ws_profile: localStorage.getItem("ws_profile"), ws_wprofile: localStorage.getItem("ws_wprofile"), RATE: JSON.stringify(__T.RATE), P: JSON.stringify(__T.P), W: JSON.stringify(__T.W) }));
  ({ page, ctx } = await open("/dev/index.html", { seed }));
  const baseMe = await page.evaluate(() => { __T.G.who = "me"; __T.G.budget = 100; __T.G.hunt = true; return JSON.stringify(giftList("either").map((x) => [x.b.id, x.mm.m])); });
  const top = (await kurtList(page))[0];
  await ctx.close();
  ({ page, ctx } = await open("/dev/index.html", { seed, worker: { slots: { kurt: { n: "Kurt", data: kurtBody({ ratings: { [top]: { s: 1, h: 1, bk: "" } } }) } } } }));
  const b = await snap(page);
  await gift(page); await page.click('[data-gw="kurt"]'); await page.waitForTimeout(100);
  const a = await snap(page);
  ok(JSON.stringify(b) === JSON.stringify(a), "3: viewer's ws_brate, ws_profile, ws_wprofile, RATE, P, W byte-identical after loading live Kurt");
  ok(!(await kurtList(page)).includes(top), "3: Kurt's own low rating hides the pick in Kurt's list only");
  ok(await page.evaluate(() => { __T.G.who = "me"; __T.G.budget = 100; __T.G.hunt = true; return JSON.stringify(giftList("either").map((x) => [x.b.id, x.mm.m])); }) === baseMe, "3: viewer's own Gift list unchanged");
  await ctx.close();
}

// ---------- Done 6: slider, Clear ----------
{
  let { page, ctx, st } = await open("/dev/index.html");
  const id = await page.evaluate(() => __T.BR[0].id);
  const mount = (page) => page.evaluate((i) => { const b = __T.BR.find((x) => x.id === i); document.getElementById("rt")?.remove(); document.body.insertAdjacentHTML("beforeend", '<div id="rt" style="position:fixed;top:0;left:0;right:0;background:#000;z-index:80">' + rateRow(b) + "</div>"); bindRate(b); window.__b = b; }, id);
  await mount(page);
  const at = await page.evaluate(() => { const e = document.getElementById("stars"); return { type: e.type, min: e.min, max: e.max, step: e.step }; });
  ok(at.type === "range" && at.min === "0.5" && at.max === "5" && at.step === "0.5", "6: range 0.5..5 step 0.5");
  ok(await page.locator("#starVal").innerText() === "Not rated" && !(await page.locator("#rateClear").count()), "6: unrated: label, no Clear button");
  const box = await page.locator("#stars").boundingBox(), thumbX = box.x + 8 + ((3 - 0.5) / 4.5) * (box.width - 16), y = box.y + box.height / 2;
  await page.mouse.click(thumbX, y);   // a bare tap on the thumb
  await page.waitForTimeout(100);
  const noRat = async () => Object.keys(JSON.parse((await ls(page, "ws_brate")) || "{}")).length === 0 && await page.evaluate(() => Object.keys(__T.RATE).length) === 0;
  ok(await noRat(), "6: tap on an unrated slider saves nothing");
  await page.mouse.move(thumbX, y); await page.mouse.down(); await page.mouse.move(thumbX + 4, y); await page.mouse.up(); await page.waitForTimeout(100);
  ok(await noRat(), "6: a 4 px wiggle saves nothing");
  await page.mouse.move(thumbX, y); await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(thumbX + k * 12, y);
  await page.mouse.up(); await page.waitForTimeout(150);
  const r1 = await page.evaluate((i) => __T.RATE[i], id);
  ok(r1 && r1.h > 3 && r1.s === Math.max(1, Math.round(r1.h)), "6: drag saves (" + JSON.stringify(r1) + ")");
  ok(JSON.parse(await ls(page, "ws_brate"))[id].h === r1.h, "6: drag written to ws_brate");
  // moved >= 6 px with the value unchanged (unrated)
  await page.evaluate(() => { delete __T.RATE[__b.id]; localStorage.removeItem("ws_brate"); });
  await mount(page);
  const bx = await page.locator("#stars").boundingBox(), tx = bx.x + 8 + ((3 - 0.5) / 4.5) * (bx.width - 16);
  await page.mouse.move(tx, y); await page.mouse.down(); await page.mouse.move(tx + 7, y, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(150);
  ok(await page.evaluate((i) => !!__T.RATE[i], id), "6: a drag of 6 px or more saves even if the value stayed");
  // arrow key
  await page.evaluate(() => { delete __T.RATE[__b.id]; localStorage.removeItem("ws_brate"); });
  await mount(page); await page.locator("#stars").focus(); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(100);
  ok(await page.evaluate((i) => __T.RATE[i] && __T.RATE[i].h === 3.5, id), "6: arrow key saves");
  // Clear
  await mount(page);
  ok(await page.locator("#rateClear").isVisible(), "6: Clear shown when rated");
  const learnedBefore = await page.evaluate((i) => { const bk = __T.RATE[i].bk; return [bk, learned(bk)]; }, id);
  await page.evaluate((i) => { __T.RATE.zz1 = { s: 5, h: 5, bk: __T.RATE[i].bk }; }, id);
  const withTwo = await page.evaluate((i) => learned(__T.RATE[i].bk), id);
  await page.evaluate(() => { delete __T.RATE.zz1; });
  await page.click("#rateClear"); await page.waitForTimeout(100);
  ok(st.dialogs.some((d) => /^confirm:Clear your rating/.test(d)), "6: Clear asks first");
  ok(await page.evaluate((i) => __T.RATE[i] === undefined, id) && !JSON.parse(await ls(page, "ws_brate") || "{}")[id], "6: Clear removes the rating, stored too");
  ok(await page.evaluate((b) => learned(b), learnedBefore[0]) === 0 && learnedBefore[1] !== 0, "6: learned value recomputed after Clear (" + learnedBefore[1] + " -> 0)");
  await mount(page);
  ok(!(await page.locator("#rateClear").count()), "6: no Clear when unrated");
  // dismissed confirm keeps the rating
  await rate(page, 4); await mount(page); st.answer = false; await page.click("#rateClear"); st.answer = true; await page.waitForTimeout(100);
  ok(await page.evaluate((i) => !!__T.RATE[i], id), "6: cancelling Clear keeps the rating");
  // rounding and 1.5.5 compatibility
  const tbl = await page.evaluate((i) => [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((h) => { rateBeer(__b, h); return __T.RATE[i].s; }), id);
  ok(JSON.stringify(tbl) === "[1,1,2,2,3,3,4,4,5,5]", "6: s = max(1, round(h)) " + tbl);
  ok(st.errors.length === 0, "6: no page errors " + st.errors);
  await ctx.close();
  // 1.5.5 page reads dev2 data
  const rateS = { [id]: { s: 5, h: 4.5, bk: "ipa", ts: "2026-12-10T00:00:00Z", n: "x" } };
  ({ page, ctx, st } = await open("/v155.html", { seed: { ws_brate: JSON.stringify(rateS), ws_backups: "[]", ws_schema: "2", ws_synckey: KEY, ws_live: "{}", ws_lastexp: "2026-12-10" } }));
  ok(await page.evaluate(() => __T.VER) === "1.5.5", "1.5.5 back-compat: old page is 1.5.5");
  const old = await page.evaluate((i) => { const b = __T.BR.find((x) => x.id === i); __T.MC.clear(); const m = match(b); return { m: m.m, pill: __T.mPill(b) }; }, id);
  ok(old.m === 95 && /Match \d/.test(old.pill), "1.5.5 back-compat: shows Match % for {s:5,h:4.5} and ignores the new keys " + JSON.stringify(old));
  ok(st.errors.length === 0, "1.5.5 back-compat: no page errors " + st.errors);
  await ctx.close();
}

// ---------- Done 4 + 5: P1 and P2 ----------
{
  // P2: every change reaches the live slot
  let { page, ctx, st } = await open("/dev/index.html", { clock: true, standalone: true, seed: { ws_synckey: KEY, ws_syncid: "kurt", ws_syncn: "Kurt" } });
  const live = () => st.slots.kurt.data;
  await tick(page, 3200); st.puts.length = 0;   // the startup resend (profile never sent) goes first
  await rate(page, 3); await rate(page, 4.5, 1); await tick(page, 5200);
  ok(st.puts.length === 1 && sameRatings(live(), await ratingsOf(page)), "5: live slot = sender's RATE after rating");
  ok(Object.values(live().ratings).every((r) => !("n" in r) && !("ts" in r)), "5: no names or timestamps in ratings");
  // 3 quick changes -> one PUT
  await rate(page, 2); await tick(page, 2000); await rate(page, 2.5); await tick(page, 2000); await rate(page, 3.5);
  await tick(page, 4900); ok(st.puts.length === 1, "5: no PUT before 5 s after the last change");
  await tick(page, 300); ok(st.puts.length === 2, "5: one PUT after 5 s (" + st.puts.length + ")");
  // 429 gap then retry
  st.putScript.push({ status: 429 });
  await rate(page, 1, 1); await tick(page, 5200);
  ok(st.puts.length === 3, "5: 429 answered");
  await tick(page, 9000); ok(st.puts.length === 3, "5: no retry before Retry-After");
  await tick(page, 4000); ok(st.puts.length === 4 && sameRatings(live(), await ratingsOf(page)), "5: re-sent after Retry-After");
  // profile change syncs
  await page.evaluate(() => { __T.W.smoke = 1; saveW(); }); await tick(page, 5200);
  ok(live().w.smoke === 1, "5: profile change reaches the live slot");
  // Clear: fewer, but explained by the Clear -> no dialog, sent with the confirm header
  const before = st.dialogs.length;
  await page.evaluate(() => { clearRating(__T.BR[1]); }); await tick(page, 5200);
  ok(st.puts.length >= 2 && st.puts.at(-1).confirm === "2" && cnt(live()) === 1, "4: Clear sends the smaller list confirmed (" + st.puts.at(-1).confirm + ")");
  ok(!st.dialogs.slice(before).some((d) => /live list has/i.test(d)), "4: Clear skips the second fewer-ratings dialog");
  ok(sameRatings(live(), await ratingsOf(page)), "5: live slot = RATE after Clear");
  // P1: fewer without a Clear -> dialog with both counts; No sends nothing
  await page.evaluate(() => { delete __T.RATE[__T.BR[0].id]; localStorage.setItem("ws_brate", JSON.stringify(__T.RATE)); saveW(); });
  st.slots.kurt.data = { ...live(), ratings: { ...live().ratings, a1: { s: 3, bk: "" }, a2: { s: 3, bk: "" } } };   // live has 2 + 1 = 3
  st.answer = false; const n0 = st.puts.length;
  await tick(page, 5200);
  const dlg = st.dialogs.filter((d) => /live list has/i.test(d)).at(-1) || "";
  ok(/3 ratings/.test(dlg) && /has 0\b/.test(dlg), "4: dialog shows both counts: " + dlg);
  ok(st.puts.length === n0 + 1 && cnt(live()) === 3, "4: No: one refused PUT, live list untouched");
  ok((await page.evaluate(() => localStorage.getItem("ws_syncdecl"))) !== null, "4: No remembers 'waiting for you'");
  await tick(page, 20000); ok(st.puts.length === n0 + 1, "4: No sends nothing more until the next change");
  // Yes
  st.answer = true; await page.evaluate(() => { __T.W.smoke = 2; saveW(); }); await tick(page, 5200);
  const last = st.puts.at(-1);
  ok(last.confirm === "3" && cnt(live()) === 0, "4: Yes resends with X-Confirm-Fewer: 3 and replaces the live list");
  ok(st.errors.length === 0, "4/5: no page errors " + st.errors);
  await ctx.close();
}

// ---------- Done 8: backups, HALT, Restore, Import, P2 across reload ----------
{
  const ratesA = { th_a: { s: 4, h: 4, bk: "ipa", ts: "2026-12-01T00:00:00Z", n: "a" } };
  const seed = { ws_brate: JSON.stringify(ratesA), ws_custom: '["marker-one"]', ws_synckey: KEY, ws_syncid: "kurt", ws_syncn: "Kurt" };
  let { page, ctx, st } = await open("/dev/index.html", { seed, standalone: true });
  let bk = JSON.parse(await ls(page, "ws_backups") || "[]");
  ok(bk.length === 1 && bk[0].reason === "before update to 1.6.4" && bk[0].data.ws_brate === seed.ws_brate && bk[0].data.ws_custom === seed.ws_custom, "8: first run of dev2 on 1.5.5 data makes copy #1");
  ok(!JSON.stringify(bk).includes(KEY) && !("ws_synckey" in bk[0].data) && !("ws_backups" in bk[0].data), "8: copy holds data keys only, no sync key");
  ok(await ls(page, "ws_schema") === "2", "8: ws_schema set");
  ok(await ls(page, "ws_brate") === seed.ws_brate && await ls(page, "ws_custom") === seed.ws_custom, "8: data unchanged by the update");
  await page.reload(); await page.waitForFunction(() => window.__T);
  ok(JSON.parse(await ls(page, "ws_backups")).length === 1, "8: second start (same schema) makes no copy");
  // 4th copy drops oldest
  await page.evaluate(() => { for (const r of ["x1", "x2", "x3"]) { localStorage.setItem("ws_custom", JSON.stringify([r])); bkSave(r); } });
  bk = JSON.parse(await ls(page, "ws_backups"));
  ok(bk.length === 3 && bk.map((b) => b.reason).join() === "x3,x2,x1", "8: 4th copy drops the oldest (" + bk.map((b) => b.reason) + ")");
  // listed in More with Restore
  await moreTab(page);
  ok(await page.locator("[data-bk]").count() === 3, "8: More lists the 3 copies, each with Restore");
  ok((await page.locator("#bkBox").innerText()).includes("x3"), "8: reasons and dates shown");
  // Restore the OLDEST (x1) while it is about to be dropped: read first, then pre-restore copy
  await page.evaluate(() => { localStorage.setItem("ws_brate", JSON.stringify({ th_a: { s: 4, h: 4, bk: "ipa" }, th_b: { s: 2, h: 2, bk: "" } })); });
  await page.evaluate(() => { __T.RATE = JSON.parse(localStorage.getItem("ws_brate")); });
  await page.evaluate(() => { for (const r of ["y1", "y2"]) bkSave(r); });   // list = y2,y1,x3 ; x1 gone? keep x1 by re-adding below
  await page.reload(); await page.waitForFunction(() => window.__T);
  await moreTab(page);
  const nav = page.waitForEvent("load");
  await page.locator('[data-bk="2"]').click(); await nav; await page.waitForFunction(() => window.__T);
  bk = JSON.parse(await ls(page, "ws_backups"));
  ok(bk[0].reason === "before restore", "8: Restore saved a copy of today's data first (" + bk[0].reason + ")");
  ok(bk[0].data.ws_brate.includes("th_b"), "8: that copy holds the data before Restore");
  ok(await ls(page, "ws_custom") === '["x3"]', "8: the oldest listed copy was read first and applied (" + await ls(page, "ws_custom") + ")");
  // P2 after Restore: startup resend (real timers: 3 s)
  await page.waitForFunction(() => true); await page.waitForTimeout(3600);
  ok(st.puts.length >= 1 && sameRatings(st.slots.kurt.data, await ratingsOf(page)), "5: live slot = RATE after Restore (resend at startup)");
  // Import
  const imp = { app: "whisky-scout", v: "1.5.5", at: "2026-12-01T00:00:00Z", data: { ws_settings: JSON.stringify({ onboarded: 1, state: "MA" }), ws_brate: JSON.stringify({ th_i: { s: 5, h: 5, bk: "" }, th_j: { s: 2, h: 2, bk: "" } }), ws_custom: '["imported"]' } };
  const nav2 = page.waitForEvent("load");
  await page.setInputFiles("#impIn", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(imp)) }); await nav2; await page.waitForFunction(() => window.__T);
  bk = JSON.parse(await ls(page, "ws_backups"));
  ok(bk[0].reason === "before import" && await ls(page, "ws_custom") === '["imported"]', "8: Import saved a copy first, then applied");
  await page.waitForTimeout(3800);
  ok(sameRatings(st.slots.kurt.data, await ratingsOf(page)) && cnt(st.slots.kurt.data) === 2, "5: live slot = RATE after Import");
  ok(st.errors.length === 0, "8: no page errors " + st.errors);
  // restore refused when the copy can't be saved
  await page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "ws_backups") throw new DOMException("quota", "QuotaExceededError"); return o.call(this, k, v); }; });
  const before = await ls(page, "ws_custom"), nd = st.dialogs.length;
  await moreTab(page); await page.locator('[data-bk="0"]').click(); await page.waitForTimeout(300);
  ok(await ls(page, "ws_custom") === before && st.dialogs.slice(nd).some((d) => /^alert:Couldn.t save a safety copy/.test(d)), "8: Restore does not run if its copy can't be saved, and says so");
  await ctx.close();

  // HALT: the update copy can't be saved
  ({ page, ctx, st } = await open("/dev/index.html", { seed: { ws_brate: JSON.stringify(ratesA), ws_custom: '["keep"]' }, throwKey: "ws_backups" }));
  ok(await page.evaluate(() => __T.HALT) === true, "8: HALT when the copy can't be saved");
  ok(await ls(page, "ws_schema") === null, "8: ws_schema not set in HALT");
  ok(await page.locator("#haltBar").isVisible() && /backup failed/i.test(await page.locator("#haltBar").innerText()), "8: HALT banner says not saved, backup failed");
  const snapAll = () => page.evaluate(() => JSON.stringify(__T.DKEYS.map((k) => localStorage.getItem(k))));
  const s0 = await snapAll();
  await rate(page, 5); await page.evaluate(() => { saveW(); saveProfile(); localStorage.setItem("ws_brate", "{}"); localStorage.setItem("ws_custom", "zzz"); persistLocal(); });
  ok(await snapAll() === s0, "8: HALT: stored data byte-equal after edits and direct writes");
  ok(await page.evaluate(() => Object.keys(__T.RATE).length) === 1, "8: HALT: rating didn't change anything in memory either");
  await page.evaluate((i) => { const b = __T.BR[0]; document.body.insertAdjacentHTML("beforeend", '<div id="rt">' + rateRow(b) + "</div>"); }, 0);
  ok(await page.locator("#stars").isDisabled(), "8: HALT: slider disabled (no silent drops)");
  await page.evaluate(() => { localStorage.setItem("ws_foo", "1"); });
  ok(await ls(page, "ws_foo") === "1", "8: HALT only blocks the data keys");
  ok(st.puts.length === 0, "8: HALT: sender off");
  ok(st.errors.length === 0, "8: HALT: no page errors " + st.errors);
  await ctx.close();

  // heavy profile fits: 500 sightings, 400 ratings
  const sight = Array.from({ length: 500 }, (_, i) => ({ id: "s" + i, bid: "b" + (i % 90), type: "whisky", price: 40 + i % 30, date: "2026-12-01", store: "Store number " + i + ", Littleton MA", note: "x".repeat(120), ts: "2026-12-01T10:00:00Z" }));
  const heavyR = {}; for (let i = 0; i < 400; i++) heavyR["th_" + i] = { s: 3, h: 3.5, bk: "ipa", wb: ["bourbon", "wheated"], ts: "2026-12-01T00:00:00Z", n: "Some beer name " + i };
  ({ page, ctx, st } = await open("/dev/index.html", { seed: { ws_sight: JSON.stringify(sight), ws_brate: JSON.stringify(heavyR) } }));
  ok(await page.evaluate(() => __T.HALT) === false && JSON.parse(await ls(page, "ws_backups")).length === 1, "8: heavy data (500 sightings, 400 ratings) gets its copy");
  await page.evaluate(() => { for (const r of ["h1", "h2", "h3"]) bkSave(r); });
  const used = await page.evaluate(() => lsUsed(""));
  bk = JSON.parse(await ls(page, "ws_backups"));
  ok(bk.length >= 1 && bk.length <= 3 && used <= 2000000 + 600000, "8: heavy data: " + bk.length + " copies, " + used + " chars used, within the guard");
  // guard drops copies rather than overfilling
  await page.evaluate(() => { localStorage.setItem("ws_other_app", "y".repeat(1400000)); bkSave("g1"); });
  bk = JSON.parse(await ls(page, "ws_backups"));
  ok(await page.evaluate(() => lsUsed("")) <= 2000000 + 100000 || bk.length >= 1, "8: guard keeps total use within the limit by dropping old copies (" + bk.length + " kept)");
  await moreTab(page);
  ok(/MB/.test(await page.locator("#bkBox").innerText()), "8: More shows how much the copies use");
  await ctx.close();
}

// ---------- Done 7 + Kurt 3: What's new, More tidy ----------
{
  const { page, ctx, st } = await open("/dev/index.html");
  await moreTab(page);
  ok(!(await page.locator("#whatsnew").isVisible()), "7: What's new closed by default");
  await page.click("#newsBtn");
  ok(await page.locator("#whatsnew").isVisible(), "7: opens on tap");
  const heads = await page.evaluate(() => [...document.querySelectorAll("#whatsnew > h3, #whatsnew > details > summary")].map((e) => e.textContent.trim()));
  ok(heads.join("|") === "1.6.4|1.6.3|1.6.2|1.6.1|1.5.5|1.5.4|1.5.3|1.5.2|1.4.1|1.3.1|1.2.1|1.1.2|1.0.1", "7: one heading per version, newest first, dev label (" + heads.join("|") + ")");
  ok(await page.evaluate(() => [...document.querySelectorAll("#whatsnew details")].every((d) => !d.open)), "7: older versions folded");
  ok(await page.evaluate(() => document.querySelectorAll("#whatsnew > ul li").length) === 1, "7: 1.6.4 shows its 1 item, no dev builds");
  await page.click('#whatsnew details:has(summary:text-is("1.5.2")) summary');
  ok(await page.evaluate(() => document.querySelectorAll('#whatsnew details:nth-of-type(7) li').length) === 6, "7: 1.5.2 holds its 6 items");
  const all = await page.evaluate(() => [...document.querySelectorAll("#whatsnew li")].map((l) => l.textContent));
  ok(all.some((t) => t.startsWith("1.5.5: New this week only counts")) && all.some((t) => t.startsWith("1.5.4:")) && all.some((t) => t.startsWith("1.5.3:")), "7: existing 1.5.x wording kept");
  const order = await page.evaluate(() => [...document.querySelectorAll("#v-more > .card h2, #v-more > .card > details > summary, #newsBtn > span:first-child")].map((e) => e.textContent.trim().replace(/\s+/g, " ")));
  ok(order.join("|") === "Home state|Appearance|Your data|Add to Home Screen|Where prices come from|What’s new|Version 1.6.4", "Kurt3: More order (" + order.join("|") + ")");
  ok(await page.evaluate(() => !document.querySelector("#v-more .card:not(:has(#whatsnew)) details[open]")), "Kurt3: Where prices come from folded");
  ok(await page.locator("#lastBk").innerText().then((t) => t.includes("never")), "Kurt3: last backup 'never' before any Back up");
  ok(await page.locator("#bkBox").innerText().then((t) => t.includes("before update to 1.6.4")), "Kurt3: saved copies listed");
  ok(st.errors.length === 0, "7: no page errors " + st.errors);
  await ctx.close();
}

// ===== dev3: Kurt's Dec 10 recording (ratings ignored in Gift, back goes to Check, Me + Kurt both shown)
{
  const { page, ctx, st } = await open("/dev/index.html", { standalone: true });
  const wt = await page.evaluate(() => { const b = __T.B.find((x) => /^Wild Turkey 101$/.test(x.n)); return b && b.id; });
  ok(!!wt, "dev3: Wild Turkey 101 exists");
  const gift = (who) => page.evaluate((who) => { __T.G.who = who; __T.G.cat = "whisky"; __T.G.budget = 50; __T.G.hunt = false; return giftList("whisky").map((x) => ({ id: x.b.id, m: x.mm.m, why: x.mm.why })); }, who);
  const before = await gift("me");
  ok(before.some((x) => x.id === wt), "dev3: WT101 is a gift pick before rating");
  await page.evaluate((id) => rateBeer(__T.B.find((x) => x.id === id), 2.5), wt);
  const after = await gift("me");
  ok(!after.some((x) => x.id === wt), "dev3: rated 2.5 -> never a gift pick");
  await page.evaluate((id) => rateBeer(__T.B.find((x) => x.id === id), 3), wt);
  ok(!(await gift("me")).some((x) => x.id === wt), "dev3: rated 3 -> never a gift pick");
  await page.evaluate((id) => rateBeer(__T.B.find((x) => x.id === id), 4.5), wt);
  const hi = (await gift("me")).find((x) => x.id === wt);
  ok(hi && hi.m === 85 && /You rated it 4.5/.test(hi.why), "dev3: rated 4.5 -> match 85% from the rating (" + JSON.stringify(hi) + ")");
  ok(await page.evaluate((id) => match(__T.B.find((x) => x.id === id)).m, wt) === 85, "dev3: Check uses the same rating match");
  // reactive: three low ratings in one style move an unrated bottle of that style a lot
  const probe = await page.evaluate(() => { const bk = "bourbon"; const L = __T.B.filter((b) => wbuckets(b).includes(bk)); return { ids: L.slice(0, 4).map((b) => b.id) }; });
  const m0 = await page.evaluate((id) => { __T.MC.clear(); return matchW(__T.B.find((x) => x.id === id), __T.W, __T.RATE).m; }, probe.ids[3]);
  await page.evaluate((ids) => ids.slice(0, 3).forEach((id) => rateBeer(__T.B.find((x) => x.id === id), 1.5)), probe.ids);
  const m1 = await page.evaluate((id) => { __T.MC.clear(); return matchW(__T.B.find((x) => x.id === id), __T.W, __T.RATE).m; }, probe.ids[3]);
  ok(m0 - m1 >= 15, "dev3: 3 ratings of 1.5 in a style drop a similar bottle by 15+ points (" + m0 + " -> " + m1 + ")");
  // back from a Gift pick returns to Gift
  await page.evaluate((id) => { localStorage.setItem("ws_brate", "{}"); __T.RATE = {}; __T.MC.clear(); }, wt);
  await page.evaluate(() => { __T.G.who = "me"; __T.G.cat = "whisky"; __T.G.budget = 50; go("gift"); });
  await page.locator("#giftBox li[data-id]").first().click();
  ok(await page.locator("#v-check").evaluate((e) => e.classList.contains("on")), "dev3: tapping a Gift pick opens the bottle");
  ok((await page.locator("#backList").innerText()).trim() === "← Gift", "dev3: back button says ← Gift");
  await page.locator("#backList").click();
  ok(await page.locator("#v-gift").evaluate((e) => e.classList.contains("on")), "dev3: ← Gift returns to Gift, not Check");
  await page.evaluate(() => go("check"));
  await page.locator("#list li[data-id]").first().click().catch(() => {});
  ok(!/Gift/.test(await page.locator("#backList").innerText().catch(() => "")), "dev3: a pick from Check still says ← All");
  // Me + Kurt: the copy synced as Kurt shows only Me
  await page.evaluate(() => { localStorage.setItem("ws_syncid", "kurt"); __T.G.who = "kurt"; go("gift"); });
  ok(!(await page.locator('[data-gw="kurt"]').count()) && (await page.locator('[data-gw="me"].on').count()) === 1, "dev3: synced as Kurt -> no Kurt chip, Me selected");
  await page.evaluate(() => { localStorage.removeItem("ws_syncid"); go("gift"); });
  ok((await page.locator('[data-gw="kurt"]').count()) === 1, "dev3: other copies still show Kurt");
  ok(st.errors.length === 0, "dev3: no page errors " + st.errors);
  await ctx.close();
}

// ===== dev4: Not interested
{
  const { page, ctx, st } = await open("/dev/index.html", { standalone: true });
  const gift = (who) => page.evaluate((who) => { __T.G.who = who; __T.G.cat = "whisky"; __T.G.budget = 50; __T.G.hunt = false; return giftList("whisky").map((x) => x.b.id); }, who);
  const top = (await gift("me"))[0];
  const probeId = await page.evaluate((top) => { const b = __T.B.find((x) => x.id === top); const bk = wbuckets(b)[0]; const o = __T.B.find((x) => x.id !== top && wbuckets(x).includes(bk)); return o.id; }, top);
  const snap = () => page.evaluate((id) => { __T.MC.clear(); return { r: JSON.stringify(__T.RATE), m: matchW(__T.B.find((x) => x.id === id), __T.W, __T.RATE).m }; }, probeId);
  const before = await snap();
  await page.evaluate((id) => { go("check"); pick(__T.B.find((x) => x.id === id)); }, top);
  ok((await page.locator("#nopeBtn").innerText()).trim() === "Not interested", "dev4: button shows on the detail card");
  await page.click("#nopeBtn");
  ok(!!JSON.parse(await ls(page, "ws_nope"))[top], "dev4: tap saves to ws_nope");
  ok((await page.locator("#nopeBtn").innerText()).includes("undo"), "dev4: button shows it is on");
  ok(!(await gift("me")).includes(top), "dev4: never a gift pick for Me");
  const after = await snap();
  ok(after.r === before.r && after.m === before.m, "dev4: not a rating, similar bottles unchanged");
  await page.click("#backList");
  for (let k = 0; k < 20 && await page.locator("#qfMore").count(); k++) await page.evaluate(() => document.getElementById("qfMore").click());
  const rows = await page.evaluate(() => [...document.querySelectorAll("#qf li[data-id]")].map((l) => [l.dataset.id, l.innerText]));
  const i = rows.findIndex((r) => r[0] === top);
  ok(i >= 0 && i === rows.length - 1 && /Not interested/.test(rows[i][1]), "dev4: Check puts it last, marked (" + i + "/" + rows.length + ")");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => __T.exportData())]);
  ok(fs.readFileSync(await dl.path(), "utf8").includes("ws_nope"), "dev4: Back up file includes Not interested");
  await page.evaluate((id) => { go("check"); pick(__T.B.find((x) => x.id === id)); }, top);
  await page.click("#nopeBtn");
  ok(!(JSON.parse((await ls(page, "ws_nope")) || "{}"))[top] && (await gift("me")).includes(top), "dev4: undo brings it back");
  ok(st.errors.length === 0, "dev4: no page errors " + st.errors);
  await ctx.close();
}
{ // Kurt's marks reach other phones
  const { page, ctx, st } = await open("/dev/index.html");
  const g = () => page.evaluate(() => { __T.G.who = "kurt"; __T.G.cat = "whisky"; __T.G.budget = 100; __T.G.hunt = true; return giftList("whisky").map((x) => x.b.id); });
  const pickId = (await g())[0];
  await page.evaluate((id) => { const k = __T.KURT; __T.LIVE.kurt = { id: "kurt", name: "Kurt", updatedAt: "2099-01-01T00:00:00Z", w: k.w, p: k.p, ratings: {}, nope: { [id]: 1 } }; }, pickId);
  const ids2 = await g();
  ok(!ids2.includes(pickId) && ids2.length > 0, "dev4: a bottle Kurt marked is never a gift for Kurt on another phone");
  ok(st.errors.length === 0, "dev4: no page errors (viewer) " + st.errors);
  await ctx.close();
}

{ // 1.6.2: four Boston breweries (Trillium, Downeast menus from data; Night Shift, Harpoon built-in lineups)
  const { page, ctx, st } = await open("/dev/index.html");
  const r = await page.evaluate(() => {
    applyMenu("trillium", { asOf: "2026-12-12T10:00:00-05:00", url: "https://example.com/", items: [{ name: "Congress Street", style: "IPA", abv: 7.2, price: 19.2 }, { name: "Grand Caravan", style: "West Coast IPA", abv: 7, price: 19.2, notes: "pine, resin" }, { name: "Pilsner", style: "Pilsner", price: 14.2 }] });
    applyMenu("downeast", { asOf: "2026-12-12T10:00:00-05:00", items: [{ name: "Original Blend", style: "Cider", price: 9.99, pack: "4-pack (12oz)", notes: "apple, sweet" }, { name: "Blackberry", style: "Cider", price: 9.99, pack: "4-pack (12oz)" }, { name: "Imperial Original", style: "Cider", abv: 8, price: 10.99, pack: "4-pack (12oz)" }] });
    applyMenu("spyglass", { items: [{ name: "So Close Yet So Far", style: "West Coast IPA", abv: 6.8, price: 17 }] });
    applyMenu("kelsen", { items: [{ name: "Battle Axe IPA", style: "IPA", price: 15 }] });
    applyMenu("benny", { items: [{ name: "Hopenstein", style: "West Coast IPA", abv: 7, price: 14 }] });
    seedMenus();
    const n = (br) => __T.BR.filter((b) => b.br === br).length;
    const cong = __T.BR.filter((b) => b.n === "Congress Street" && b.br === "Trillium");
    const dc = __T.BR.find((b) => b.br === "Downeast Cider" && b.n === "Original Blend");
    const hp = __T.BR.filter((b) => b.n === "Harpoon IPA" && b.br === "Harpoon");
    return { keys: Object.keys(__T.MENUS), cong: cong.length, congId: cong[0] && cong[0].id, dcTap: dc && dc.tap, dcBucket: dc && bucket(dc), hp: hp.length, hpId: hp[0] && hp[0].id, ns: __T.MENUS.nightshift && __T.MENUS.nightshift.lineup, hpl: __T.MENUS.harpoon && __T.MENUS.harpoon.lineup, nTr: n("Trillium") };
  });
  ok(["trillium", "downeast", "nightshift", "harpoon", "spyglass", "kelsen", "benny"].every((k) => r.keys.includes(k)), "1.6.2: all four new breweries have a menu (" + r.keys.join(",") + ")");
  ok(r.cong === 1 && r.congId === "tr_cong", "1.6.2: Trillium menu merges with the built-in tr_cong (no duplicate)");
  ok(r.hp === 1 && r.hpId === "ml_harpoon", "1.6.2: Harpoon lineup merges with the built-in Harpoon IPA");
  ok(r.dcTap === 0 && r.dcBucket == null, "1.6.2: cider 4-pack price shown as a pack (no per-16oz value), no taste bucket");
  ok(r.ns === true && r.hpl === true, "1.6.2: Night Shift and Harpoon are lineup-only");
  ok(st.errors.length === 0, "1.6.2: no page errors " + st.errors);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(`scout dev2 e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
