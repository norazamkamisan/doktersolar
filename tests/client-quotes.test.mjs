// Quotations customers sign: prices, who sees what, signing, and the API against a fake Google Drive.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import middleware, { createSession } from '../middleware.js';
import { priceOm } from '../server/client-quotes.mjs';
import { saveQuoteChange } from '../server/quote-store.mjs';
import { GET as list, POST as staff } from '../api/quotes.js';
import { GET as dataGet, POST as dataPost } from '../api/data.js';

const sign = staff; // /api/sign is rewritten to the same function
const SECRET = 'site-password-for-tests';
const SITE = 'https://doktersolar.example';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
let text = '';
const file = () => JSON.parse(text);
const project = { id: 'p1', customerName: 'Pn Siti', phone: '0123456789', address: '1 Jalan A, Johor', status: 'Designing', salespersonId: 'sp1', systemKw: 5, panelCount: 8, energy: { pricePerWatt: 3 }, design: { panelWattage: 620 }, quote: { discount: 500 }, updatedAt: '2026-12-01T00:00:00.000Z' };

beforeEach(() => {
  process.env.SITE_PASSWORD = SECRET;
  delete process.env.SESSION_SECRET;
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY = JSON.stringify({ client_email: 'r@e.com', private_key: privateKey });
  process.env.DRIVE_FILE_ID = 'f1';
  text = JSON.stringify({ format: 'doktersolar.v1', savedAt: null, settings: { companyName: 'Pumar Solar' }, projects: [project], deleted: {}, users: [{ id: 'sp1', loginId: 'ali', ver: 'v1' }, { id: 'sp2', loginId: 'abu', ver: 'v1' }] });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/token')) return Response.json({ access_token: 't', expires_in: 3600 });
    if (u.includes('/upload/')) return (text = String(init.body)), Response.json({ id: 'f1' });
    return new Response(text);
  };
});
const cookie = async (who) => `ds_session=${await createSession(SECRET, who)}`;
const admin = { role: 'admin', userId: '', version: '' };
const ali = { role: 'sales', userId: 'sp1', version: 'v1' };
const abu = { role: 'sales', userId: 'sp2', version: 'v1' };
const call = async (fn, body, who) => {
  const r = await fn(new Request(SITE + '/api/x', { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: who ? { cookie: await cookie(who) } : {} }));
  return { status: r.status, ...(await r.json()) };
};
const om = { op: 'create', kind: 'om', client: 'En Ali', phone: '012-3456789', address: 'Skudai, Johor', pkg: 'N2' };
const pen = [[10, 100, 60, 40, 120, 150, 200, 60], [220, 100, 300, 90]];
const tokenOf = (id) => file().quotes.find((q) => q.id === id).token;

test('prices match the poster', () => {
  assert.equal(priceOm({ pkg: 'S1' }).total, 1600);
  const m = priceOm({ pkg: 'N2', pay: 'monthly' });
  assert.deepEqual([m.monthly, m.total, m.months], [222, 5328, 24]);
  assert.equal(priceOm({ pkg: 'D3', pay: 'monthly' }).total, 11016);
  assert.equal(priceOm({ pkg: 'N1', extraWall: 2, extraCassette: 1 }).total, 2560 + 2 * 120 * 2 + 250 * 2);
  const x = priceOm({ pkg: 'D1', pay: 'monthly', extraWall: 1 });
  assert.equal(x.monthly, 311 + 42);
  assert.equal(x.items.reduce((a, i) => a + i.amount, 0), x.total);
  assert.equal(priceOm({ pkg: 'S1', extraWall: 5 }).total, 1600);
  assert.equal(priceOm({ pkg: 'XA', qty: 2 }).total, 1400);
  for (const pkg of ['', 'S4', 'constructor', '__proto__']) assert.throws(() => priceOm({ pkg }), /package/);
});

test('staff side needs a login; the customer page does not', async () => {
  assert.equal((await call(list, null)).status, 401);
  assert.equal((await call(staff, om)).status, 401);
  assert.equal((await call(staff, { op: 'cancel', id: 'x' })).status, 401);
  // the public path reaches this function without the middleware: no secret must not mean admin
  process.env.VERCEL = '1';
  delete process.env.SITE_PASSWORD;
  assert.equal((await call(list, null)).status, 503);
  assert.equal((await call(staff, om)).status, 503);
  delete process.env.VERCEL;
  process.env.SITE_PASSWORD = SECRET;
  const pass = async (p) => (await middleware(new Request(SITE + p))).headers.get('x-middleware-next') === '1';
  assert.ok((await pass('/sign')) && (await pass('/api/sign')));
  assert.ok(!(await pass('/api/quotes')) && !(await pass('/quotations')) && !(await pass('/sign/x')));
});

test('make, view and sign an O&M quotation', async () => {
  const r = await call(staff, { ...om, total: 1, amount: 1, pay: 'monthly' }, ali);
  assert.equal(r.status, 200);
  assert.equal(r.quote.no, 'OM-0001');
  assert.equal(r.quote.total, 5328);
  assert.match(r.quote.link, /^https:\/\/doktersolar\.example\/sign#[0-9a-f]{64}$/);
  const token = tokenOf(r.quote.id);
  const v = await call(sign, { token, op: 'view' });
  assert.equal(v.status + v.client + v.monthly, 'openEn Ali222');
  assert.ok(!/createdBy|salespersonId|3456789|pricePerWatt/.test(JSON.stringify(v)));
  assert.equal(v.company.name, 'Green Magnitude Sdn Bhd');
  const ok = { token, op: 'sign', name: 'Ali bin Abu', agree: true, hash: v.hash, signature: pen };
  for (const [x, m] of [[{ name: '' }, /name/], [{ agree: 'yes' }, /tick/], [{ hash: 'x' }, /again/], [{ signature: [[1, 1, 2, 2]] }, /sign in/], [{ signature: [['<script>', 1, 2, 3, 4, 5, 6, 7, 8, 9]] }, /sign in/]]) {
    const e = await call(sign, { ...ok, ...x });
    assert.equal(e.status, 400);
    assert.match(e.error, m);
  }
  const s = await call(sign, ok);
  assert.equal(s.status, 'signed');
  assert.equal(s.signedBy, 'Ali bin Abu');
  assert.match((await call(sign, ok)).error, /already been signed/);
  assert.match((await call(sign, { token, op: 'decline' })).error, /already been signed/);
  assert.equal((await call(sign, { token: 'a'.repeat(64), op: 'view' })).status, 404);
  assert.equal((await call(staff, { op: 'cancel', id: r.quote.id }, ali)).status, 403);
  assert.equal((await call(staff, { op: 'cancel', id: r.quote.id }, admin)).quote.status, 'cancelled');
});

test('salespeople see only their own, and cannot set prices', async () => {
  const a = await call(staff, om, ali);
  assert.equal((await call(list, null, ali)).quotes.length, 1);
  assert.equal((await call(list, null, abu)).quotes.length, 0);
  assert.equal((await call(list, null, admin)).quotes.length, 1);
  assert.equal((await call(staff, { op: 'cancel', id: a.quote.id }, abu)).status, 404);
  const service = { ...om, kind: 'service', title: 'Leak repair', items: [{ name: 'Seal', qty: 2, amount: 300 }] };
  assert.match((await call(staff, service, ali)).error, /admin/);
  assert.equal((await call(staff, service, admin)).quote.total, 300);
  assert.match((await call(staff, { ...om, phone: '1' }, ali)).error, /WhatsApp/);
});

test('a signed solar proposal wins the project, at the saved price', async () => {
  const solar = { op: 'create', kind: 'solar', projectId: 'p1', expect: 14500, snapshot: '#z=' + 'a'.repeat(40) };
  assert.match((await call(staff, { ...solar, expect: 1 }, ali)).error, /not saved yet/);
  assert.equal((await call(staff, solar, abu)).status, 400);
  const r = await call(staff, solar, ali);
  assert.equal(r.quote.total, 14500);
  assert.equal(r.quote.snapshot, undefined);
  const token = tokenOf(r.quote.id);
  const v = await call(sign, { token, op: 'view' });
  assert.equal(v.snapshot, solar.snapshot);
  await call(sign, { token, op: 'sign', name: 'Siti', agree: true, hash: v.hash, signature: pen });
  assert.equal(file().projects[0].status, 'Won');
});

test('project saves keep the quotations, and never send them out', async () => {
  await call(staff, om, admin);
  const r = await call(dataPost, { upsert: [{ ...project, updatedAt: '2027-01-02T00:00:00.000Z' }] }, admin);
  assert.equal(r.status, 200);
  assert.equal(file().quotes.length, 1);
  assert.equal((await call(dataGet, null, admin)).quotes, undefined);
});

test('expired and declined', async () => {
  const r = await call(staff, om, admin);
  const d = file();
  d.quotes[0].validUntil = '2020-01-01';
  text = JSON.stringify(d);
  const token = tokenOf(r.quote.id);
  assert.equal((await call(sign, { token, op: 'view' })).status, 'expired');
  assert.equal((await call(sign, { token, op: 'decline' })).status, 409);
  const b = await call(staff, om, admin);
  assert.equal(b.quote.no, 'OM-0002');
  assert.equal((await call(sign, { token: tokenOf(b.quote.id), op: 'decline', reason: 'Mahal' })).status, 'declined');
  assert.equal((await call(list, null, admin)).quotes.find((q) => q.id === b.quote.id).reply, 'Mahal');
});

test('a signature survives another device saving at the same moment', async () => {
  const start = JSON.stringify({ format: 'doktersolar.v1', projects: [], quotes: [{ id: 'q', status: 'open' }] });
  let stored = start;
  let clash = true;
  const out = await saveQuoteChange({ read: async () => stored, write: async (t) => { stored = clash ? start : t; clash = false; } }, (data) => ({ data: { ...data, quotes: [{ id: 'q', status: 'signed' }] }, quote: { id: 'q', status: 'signed' } }), { pause: 1 });
  assert.equal(out.status, 'signed');
  assert.equal(JSON.parse(stored).quotes[0].status, 'signed');
});
