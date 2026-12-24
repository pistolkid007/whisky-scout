// Offline test of worker.js: a hand-made KV and plain Request objects. Run: node sync/test.mjs
import worker from './worker.js';
import { createHash } from 'node:crypto';

const KEY = 'test-key-not-real-' + 'x'.repeat(10); // throwaway test values, not anyone's key
const KEY2 = 'other-test-key-not-real-' + 'y'.repeat(10);
const hx = (k) => createHash('sha256').update(k).digest('hex');
const SLOTS = JSON.stringify({ kurt: { n: 'Kurt', h: hx(KEY) }, ann: { n: 'Ann', h: hx(KEY2) } });
const GH = 'https://pistolkid007.github.io';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL: ' + m); } };

function kv() { const m = new Map(); const s = { m, puts: 0, gets: 0, get: async (k) => { s.gets++; return m.get(k) ?? null; }, put: async (k, v) => { s.puts++; m.set(k, v); } }; return s; }
const mkenv = (slots = SLOTS) => ({ SYNC: kv(), SLOTS: slots });
const call = (env, method, opt = {}) => worker.fetch(new Request('https://x.test/' + (opt.path || 'p/kurt'), { method, headers: opt.headers || {}, body: opt.body }), env);
const rat = (n) => { const o = {}; for (let i = 0; i < n; i++) o['b' + i] = { s: 5, h: 4.5, bk: 'x' }; return o; };
const body = (t, n = 1, extra) => JSON.stringify(Object.assign({ updatedAt: t, w: { v: 1 }, p: { v: 1 }, ratings: rat(n) }, extra));
const put = (env, b, key = KEY, h = {}, path = 'p/kurt') => call(env, 'PUT', { path, headers: Object.assign(key ? { 'X-Sync-Key': key } : {}, h), body: b });
const age = (env, id) => { const k = 'p:' + id; const rec = JSON.parse(env.SYNC.m.get(k)); rec.serverAt -= 301000; env.SYNC.m.set(k, JSON.stringify(rec)); };

// GET: empty store returns exactly the 4 keys
{
  const env = mkenv();
  const r = await call(env, 'GET', { headers: { Origin: GH } });
  const j = await r.json();
  ok(r.status === 200, 'GET /p/kurt 200');
  ok(JSON.stringify(Object.keys(j).sort()) === '["nope","p","ratings","updatedAt","w"]', 'GET exact 5 keys');
  ok(j.updatedAt === '' && j.w === null && j.p === null && Object.keys(j.ratings).length === 0, 'empty values');
  ok(r.headers.get('content-type').includes('application/json'), 'json type');
  ok(r.headers.get('cache-control') === 'no-cache', 'no-cache');
  ok(r.headers.get('access-control-allow-origin') === GH, 'CORS github.io on GET');
  const o = await call(env, 'GET', { headers: { Origin: 'https://evil.example' } });
  ok(!o.headers.get('access-control-allow-origin'), 'no CORS for other origin');
  const c = await call(env, 'GET', { headers: { Origin: 'https://abc.claudeusercontent.com' } });
  ok(!c.headers.get('access-control-allow-origin'), 'no CORS for claudeusercontent');
  // M1: preflight must allow X-Confirm-Fewer
  const op = await call(env, 'OPTIONS', { headers: { Origin: GH } });
  const ah = op.headers.get('access-control-allow-headers') || '';
  ok(op.status === 204 && /X-Sync-Key/.test(ah) && /X-Confirm-Fewer/.test(ah) && /Content-Type/.test(ah) && op.headers.get('access-control-max-age') === '86400', 'OPTIONS allows X-Sync-Key, X-Confirm-Fewer, Content-Type');
  ok(/PUT/.test(op.headers.get('access-control-allow-methods')), 'OPTIONS allows PUT');
}
// routing: 404s, id pattern, unknown slot
{
  const env = mkenv();
  for (const p of ['other', 'kurt', 'p/nobody', 'p/KURT', 'p/ku_rt', 'p/' + 'a'.repeat(25), 'p/kurt/x', 'p/']) ok((await call(env, 'GET', { path: p })).status === 404, '404 ' + p);
  ok((await put(env, body('2026-12-10T10:00:00Z'), KEY, {}, 'p/nobody')).status === 404, 'PUT unknown slot 404');
  ok(env.SYNC.puts === 0, 'no write for unknown slot');
}
// GET /p lists configured slots
{
  const env = mkenv();
  await put(env, body('2026-12-10T10:00:00Z'));
  const r = await call(env, 'GET', { path: 'p' });
  const j = await r.json();
  ok(r.status === 200 && Array.isArray(j) && j.length === 2, 'GET /p lists two slots');
  ok(JSON.stringify(Object.keys(j[0]).sort()) === '["id","n","updatedAt"]', '/p entries have id, n, updatedAt only');
  ok(j.find((x) => x.id === 'kurt').updatedAt === '2026-12-10T10:00:00Z' && j.find((x) => x.id === 'ann').updatedAt === '', '/p updatedAt per slot');
  ok(!JSON.stringify(j).includes(hx(KEY)), '/p never shows a hash');
}
// whoami
{
  const env = mkenv();
  const r = await call(env, 'GET', { path: 'whoami', headers: { 'X-Sync-Key': KEY } });
  ok(r.status === 200 && JSON.stringify(await r.json()) === '{"id":"kurt","n":"Kurt"}', 'whoami KEY = kurt');
  const r2 = await call(env, 'GET', { path: 'whoami', headers: { 'X-Sync-Key': KEY2 } });
  ok(r2.status === 200 && (await r2.json()).id === 'ann', 'whoami KEY2 = ann');
  ok((await call(env, 'GET', { path: 'whoami', headers: { 'X-Sync-Key': 'wrong' } })).status === 401, 'whoami wrong key 401');
  ok((await call(env, 'GET', { path: 'whoami' })).status === 401, 'whoami no key 401');
  ok(env.SYNC.gets === 0, 'whoami reads no KV');
  const u = mkenv('{"kurt":{"n":"Kurt","h":"UNSET"}}');
  ok((await call(u, 'GET', { path: 'whoami', headers: { 'X-Sync-Key': 'UNSET' } })).status === 401, 'whoami with UNSET hash 401');
}
// auth: key A on slot B is 401
{
  const env = mkenv();
  ok((await put(env, body('2026-12-10T10:00:00Z'), null)).status === 401, 'no key 401');
  ok((await put(env, body('2026-12-10T10:00:00Z'), 'wrong-key')).status === 401, 'wrong key 401');
  ok((await put(env, body('2026-12-10T10:00:00Z'), KEY, {}, 'p/ann')).status === 401, 'key for kurt on slot ann = 401');
  ok((await put(env, body('2026-12-10T10:00:00Z'), KEY2, {}, 'p/kurt')).status === 401, 'key for ann on slot kurt = 401');
  ok(env.SYNC.puts === 0, 'no KV write on 401');
  ok((await put(env, body('2026-12-10T10:00:00Z'), KEY2, {}, 'p/ann')).status === 204, 'ann key on ann slot 204');
  ok(env.SYNC.m.has('p:ann') && !env.SYNC.m.has('p:kurt'), 'writes only p:ann');
  ok(JSON.parse(await (await call(env, 'GET', { path: 'p/kurt' })).text()).ratings && Object.keys((await (await call(env, 'GET', { path: 'p/kurt' })).json()).ratings).length === 0, 'kurt slot untouched by ann');
}
// UNSET placeholder (and malformed hash) rejects every PUT, even with any key
for (const h of ['UNSET', '', undefined, 'abc']) {
  const env = mkenv(JSON.stringify({ kurt: { n: 'Kurt', h } }));
  ok((await put(env, body('2026-12-10T10:00:00Z'))).status === 401, 'hash ' + h + ' rejects PUT');
  ok((await put(env, body('2026-12-10T10:00:00Z'), 'UNSET')).status === 401, 'key "UNSET" refused when hash ' + h);
  ok(env.SYNC.puts === 0, 'no write when hash ' + h);
}
for (const s of [undefined, '', 'not json', '[]']) {
  const env = { SYNC: kv(), SLOTS: s };
  ok((await call(env, 'GET')).status === 404 && (await put(env, body('2026-12-10T10:00:00Z'))).status === 404, 'bad SLOTS ' + s + ' = no slots');
}
// success, GET roundtrip, extra fields dropped, gap, older
{
  const env = mkenv();
  const r = await put(env, body('2026-12-10T10:00:00Z', 1, { evil: 1 }), KEY, { Origin: GH });
  ok(r.status === 204, 'PUT 204');
  ok(r.headers.get('access-control-allow-origin') === GH, 'CORS on PUT');
  const j = await (await call(env, 'GET')).json();
  ok(j.updatedAt === '2026-12-10T10:00:00Z' && j.ratings.b0.h === 4.5, 'GET returns what was put');
  ok(JSON.stringify(Object.keys(j).sort()) === '["nope","p","ratings","updatedAt","w"]', 'still 5 keys, extra dropped');
  ok(!JSON.stringify([...env.SYNC.m.values()]).includes('evil'), 'extra field not stored');
  ok(!JSON.stringify([...env.SYNC.m.values()]).includes(KEY), 'key not stored');
  const n = env.SYNC.puts;
  ok((await put(env, body('2026-12-10T10:00:00Z'))).status === 204 && env.SYNC.puts === n, 'equal body: 204, no KV write');
  const g = await put(env, body('2026-12-10T10:01:00Z', 2));
  ok(g.status === 429, '429 inside 5-minute gap');
  const ra = Number(g.headers.get('retry-after'));
  ok(ra > 0 && ra <= 300, 'Retry-After 1..300 (' + ra + ')');
  ok(env.SYNC.puts === n, 'no write on 429');
  // per-slot gap: ann is not held up by kurt's write
  ok((await put(env, body('2026-12-10T10:01:00Z'), KEY2, {}, 'p/ann')).status === 204, 'gap is per slot');
  const o = await put(env, body('2026-12-09T10:00:00Z', 2));
  ok(o.status === 409 && (await o.json()).error === 'older', '409 older');
  age(env, 'kurt');
  ok((await put(env, body('2026-12-10T10:06:00Z', 2))).status === 204, 'write after gap');
}
// P1: fewer ratings refused unless confirmed with the stored count
{
  const env = mkenv();
  await put(env, body('2026-12-10T10:00:00Z', 5)); age(env, 'kurt');
  const r = await put(env, body('2026-12-10T10:10:00Z', 2));
  const j = await r.json();
  ok(r.status === 409 && j.error === 'fewer' && j.stored === 5 && j.sent === 2, '409 fewer with counts ' + JSON.stringify(j));
  ok(JSON.parse(env.SYNC.m.get('p:kurt')).data.updatedAt === '2026-12-10T10:00:00Z', 'nothing written on 409 fewer');
  ok((await put(env, body('2026-12-10T10:10:00Z', 2), KEY, { 'X-Confirm-Fewer': '4' })).status === 409, 'stale confirm (4 != 5) refused');
  ok((await put(env, body('2026-12-10T10:10:00Z', 2), KEY, { 'X-Confirm-Fewer': 'yes' })).status === 409, 'junk confirm refused');
  ok((await put(env, body('2026-12-10T10:10:00Z', 0), KEY)).status === 409, 'empty list refused (fewer)');
  ok((await put(env, body('2026-12-10T10:10:00Z', 2), KEY, { 'X-Confirm-Fewer': '5' })).status === 204, 'right confirm (5) accepted');
  ok(Object.keys(JSON.parse(env.SYNC.m.get('p:kurt')).data.ratings).length === 2, 'two ratings stored after confirm');
  age(env, 'kurt');
  ok((await put(env, body('2026-12-10T10:20:00Z', 2))).status === 204, 'same count is fine');
  age(env, 'kurt');
  ok((await put(env, body('2026-12-10T10:30:00Z', 9))).status === 204, 'more ratings is fine');
  // confirm header can't beat auth/older
  const env2 = mkenv(); await put(env2, body('2026-12-10T10:00:00Z', 3));
  ok((await put(env2, body('2026-12-10T10:10:00Z', 1), 'wrong', { 'X-Confirm-Fewer': '3' })).status === 401, 'confirm without key still 401');
  ok((await put(env2, body('2026-12-09T10:10:00Z', 1), KEY, { 'X-Confirm-Fewer': '3' })).status === 409, 'confirm does not beat older');
}
// size and shape
{
  const env = mkenv();
  const big = body('2026-12-10T10:00:00Z', 1, { ratings: { z: 'x'.repeat(130 * 1024) } });
  ok((await put(env, big)).status === 413, '413 over 128 KB (actual body)');
  const r = await call(env, 'PUT', { headers: { 'X-Sync-Key': KEY, 'Content-Length': String(200 * 1024) }, body: body('2026-12-10T10:00:00Z') });
  ok(r.status === 413, '413 by Content-Length');
  ok((await put(env, 'not json')).status === 400, '400 bad json');
  ok((await put(env, JSON.stringify({ updatedAt: 't', w: {}, p: {} }))).status === 400, '400 missing ratings');
  ok((await put(env, JSON.stringify({ updatedAt: 5, w: {}, p: {}, ratings: {} }))).status === 400, '400 updatedAt not string');
  ok((await put(env, JSON.stringify({ updatedAt: 't', w: [], p: {}, ratings: {} }))).status === 400, '400 w array');
  ok((await put(env, JSON.stringify({ updatedAt: 't', w: {}, p: {}, ratings: [] }))).status === 400, '400 ratings array');
  ok((await put(env, body('2026-12-10T10:00:00Z'), KEY, { Origin: 'https://evil.example' })).status === 403, '403 PUT from other origin');
  ok((await call(env, 'DELETE', { headers: { 'X-Sync-Key': KEY } })).status === 405, '405 DELETE');
  ok((await call(env, 'GET', { path: 'whoami', headers: {} })).status === 401 && (await call(env, 'PUT', { path: 'p', body: '{}' })).status === 405, '405 PUT /p');
  ok(env.SYNC.puts === 0, 'nothing written by bad requests');
}
// dev4: Not interested ids
{
  const env = mkenv();
  env.SYNC.m.set('p:kurt', JSON.stringify({ data: { updatedAt: '2026-12-10T09:00:00Z', w: { v: 1 }, p: { v: 1 }, ratings: {} }, serverAt: 0 }));
  const j0 = await (await call(env, 'GET')).json();
  ok(JSON.stringify(j0.nope) === '{}' && Object.keys(j0).length === 5, 'dev4: record saved before dev4 returns nope:{}');
  const env2 = mkenv();
  ok((await put(env2, body('2026-12-10T10:00:00Z', 1, { nope: { wt101: 1, b9: '2026' } }), KEY, { Origin: GH })).status === 204, 'dev4: PUT with nope 204');
  const j = await (await call(env2, 'GET')).json();
  ok(JSON.stringify(j.nope) === '{"wt101":1,"b9":1}', 'dev4: nope round-trips as ids ' + JSON.stringify(j.nope));
  const env3 = mkenv();
  await put(env3, body('2026-12-10T10:00:00Z', 1, { nope: ['a', 'b'] }), KEY, { Origin: GH });
  ok(JSON.stringify((await (await call(env3, 'GET')).json()).nope) === '{}', 'dev4: array nope stored as {}');
  const big = {}; for (let i = 0; i < 3000; i++) big['x' + i] = 1;
  const env4 = mkenv();
  await put(env4, body('2026-12-10T10:00:00Z', 1, { nope: big }), KEY, { Origin: GH });
  ok(JSON.stringify((await (await call(env4, 'GET')).json()).nope) === '{}', 'dev4: 3000-key nope stored as {}');
}
// POST /scan (1.6.5): key, origin, not set up, shape, size, daily cap, Claude reply parsing. fetch is mocked; nothing leaves this machine.
{
  const realFetch = globalThis.fetch;
  let calls = 0, lastBody = null, replyText = '{"quality":"good","beers":[{"name":"A"}]}', replyStatus = 200;
  globalThis.fetch = async (u, o) => { calls++; lastBody = JSON.parse(o.body); return new Response(JSON.stringify({ content: [{ type: 'text', text: replyText }] }), { status: replyStatus }); };
  const IMG = Buffer.from('fakejpeg').toString('base64');
  const sb = (x) => JSON.stringify(Object.assign({ prompt: 'read it', image: IMG, mediaType: 'image/jpeg' }, x));
  const scan = (env, b, key = KEY, h = {}) => call(env, 'POST', { path: 'scan', headers: Object.assign(key ? { 'X-Sync-Key': key } : {}, { 'Content-Type': 'application/json' }, h), body: b });
  const env = Object.assign(mkenv(), { ANTHROPIC_API_KEY: 'test-api-key-not-real' });
  ok((await scan(env, sb(), null)).status === 401, 'scan no key 401');
  ok((await scan(env, sb(), 'wrong')).status === 401, 'scan wrong key 401');
  ok((await scan(env, sb(), KEY, { Origin: 'https://evil.example' })).status === 403, 'scan other origin 403');
  ok((await scan(mkenv(), sb(), KEY, { Origin: GH })).status === 503, 'scan without API key 503');
  ok((await call(env, 'GET', { path: 'scan', headers: { 'X-Sync-Key': KEY } })).status === 405, 'GET /scan 405');
  ok((await scan(env, 'not json')).status === 400, 'scan bad json 400');
  ok((await scan(env, sb({ mediaType: 'image/gif' }))).status === 400, 'scan bad type 400');
  ok((await scan(env, sb({ image: 'not base64!' }))).status === 400, 'scan bad image 400');
  ok((await scan(env, sb({ prompt: '' }))).status === 400, 'scan empty prompt 400');
  ok((await scan(env, sb({ image: 'A'.repeat(4 * 1024 * 1024 + 10) }))).status === 413, 'scan too large 413');
  ok(calls === 0, 'no Claude call for refused scans');
  const r = await scan(env, sb(), KEY, { Origin: GH });
  const j = await r.json();
  ok(r.status === 200 && j.beers[0].name === 'A', 'scan 200 returns parsed JSON');
  ok(r.headers.get('access-control-allow-origin') === GH, 'scan CORS github.io');
  ok(lastBody.model === 'claude-sonnet-5-6' && j._model === 'best', 'scan default model is Sonnet');
  await scan(env, sb({ tier: 'fast' }));
  ok(lastBody.model === 'claude-haiku-5-5', 'tier fast uses Haiku');
  await scan(env, sb({ tier: 'claude-opus-5-6' }));
  ok(lastBody.model === 'claude-sonnet-5-6', 'unknown tier cannot pick a model');
  ok(lastBody.messages[0].content[0].source.data === IMG && lastBody.messages[0].content[1].text === 'read it', 'scan sends image and prompt');
  replyText = 'Here you go:\n```json\n{"beers":[]}\n```';
  ok((await scan(env, sb(), KEY2)).status === 200, 'scan strips fences (other slot works)');
  replyText = 'no json here';
  ok((await scan(env, sb())).status === 502, 'scan unreadable reply 502');
  replyText = '{}'; replyStatus = 529;
  ok((await scan(env, sb())).status === 429, 'scan Claude overloaded 429');
  replyStatus = 500;
  ok((await scan(env, sb())).status === 502, 'scan Claude error 502');
  replyStatus = 200;
  const capped = Object.assign(mkenv(), { ANTHROPIC_API_KEY: 'x', SCAN_DAILY: '2' });
  ok((await scan(capped, sb())).status === 200 && (await scan(capped, sb())).status === 200, 'two scans under cap');
  const c3 = await scan(capped, sb());
  ok(c3.status === 429 && (await c3.json()).error === 'daily limit', 'third scan hits daily cap');
  const keys = [...capped.SYNC.m.keys()];
  ok(keys.length === 1 && /^scan:kurt:\d{4}-\d\d-\d\d$/.test(keys[0]), 'only a day count is stored');
  const op = await call(env, 'OPTIONS', { path: 'scan', headers: { Origin: GH } });
  ok(/POST/.test(op.headers.get('access-control-allow-methods')), 'OPTIONS allows POST');
  globalThis.fetch = realFetch;
}
console.log(`whisky-scout sync test: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
