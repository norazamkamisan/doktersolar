// DIR-004 part 2 sign-in hardening: SESSION_SECRET, named admins (and retiring the shared admin
// login), login rate limits and the password policy. Against a fake Google Drive and a fake
// Upstash Redis (no network). Run with: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createSession, hmac, sessionSecret, verifySession } from '../server/session.mjs';
import { emptyData, parseData } from '../server/data-merge.mjs';
import { passwordProblem } from '../server/password-policy.mjs';
import { MAX_PER_IP, MAX_PER_LOGIN } from '../server/rate-limit.mjs';
import { POST as loginPost } from '../api/login.js';
import { GET as dataGet } from '../api/data.js';
import { DELETE as usersDelete, GET as usersGet, POST as usersPost } from '../api/users.js';
import { GET as leadInboxGet } from '../api/lead-inbox.js';

const SITE_PASSWORD = 'shared-site-password-for-tests';
const SESSION_SECRET = 'a-separate-random-session-secret-0123456789abcdef';
const SITE = 'https://doktersolar.example';
const ADMIN_PW = 'Teh-Tarik-Kurang-Manis';
const SALES_PW = 'Nasi-Lemak-Pedas-88';

let driveText = '';
let redis = null; // Map when the fake Upstash is "configured"
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

function fakeRedis(commands) {
  return commands.map(([cmd, key, ...args]) => {
    if (cmd === 'GET') return { result: redis.has(key) ? String(redis.get(key)) : null };
    if (cmd === 'INCR') return { result: redis.set(key, (redis.get(key) ?? 0) + 1).get(key) };
    if (cmd === 'EXPIRE') return { result: 1, ttl: args[0] };
    if (cmd === 'DEL') return { result: redis.delete(key) ? 1 : 0 };
    return { error: `unknown ${cmd}` };
  });
}

beforeEach(() => {
  process.env.SITE_PASSWORD = SITE_PASSWORD;
  process.env.SESSION_SECRET = SESSION_SECRET;
  delete process.env.ALLOW_SITE_PASSWORD_LOGIN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY = JSON.stringify({ client_email: 'robot@example.iam.gserviceaccount.com', private_key: privateKey });
  process.env.DRIVE_FILE_ID = 'file123';
  driveText = JSON.stringify(emptyData());
  redis = null;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://redis.example/pipeline') {
      if (init.headers?.Authorization !== 'Bearer redis-token') return new Response('unauthorized', { status: 401 });
      return Response.json(fakeRedis(JSON.parse(init.body)));
    }
    if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'tok', expires_in: 3600 });
    if (u.includes('/upload/drive/v3/files/file123')) {
      driveText = String(init.body);
      return Response.json({ id: 'file123' });
    }
    if (u.includes('/drive/v3/files/file123')) return new Response(driveText, { status: 200 });
    return new Response('not found', { status: 404 });
  };
});

const useRedis = () => {
  process.env.KV_REST_API_URL = 'https://redis.example';
  process.env.KV_REST_API_TOKEN = 'redis-token';
  redis = new Map();
};
const req = (path, cookie, init = {}) => new Request(SITE + path, { ...init, headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) } });
const login = (loginId, password, ip = '203.0.113.7') =>
  loginPost(new Request(SITE + '/api/login', { method: 'POST', headers: { 'x-real-ip': ip }, body: new URLSearchParams({ loginId, password, next: '/home' }) }));
const sessionFrom = (res) => res.headers.get('set-cookie')?.split(';')[0];
const errorOf = (res) => new URL(res.headers.get('location'), SITE).searchParams.get('error');
const sharedAdmin = async () => `ds_session=${await createSession(SESSION_SECRET, { role: 'admin' })}`;
const post = (cookie, body) => usersPost(req('/api/users', cookie, { method: 'POST', body: JSON.stringify(body) }));

/* ------------------------------------------------------------------ */
/* Session secret                                                      */
/* ------------------------------------------------------------------ */

test('sessions are signed with SESSION_SECRET, not the site password, when it is set', async () => {
  const token = sessionFrom(await login('', SITE_PASSWORD)).split('=')[1];
  assert.ok(await verifySession(token, SESSION_SECRET));
  assert.equal(await verifySession(token, SITE_PASSWORD), null);
  // before SESSION_SECRET is added in Vercel, the site password still signs (nobody is signed out by deploying)
  delete process.env.SESSION_SECRET;
  assert.equal(sessionSecret(), SITE_PASSWORD);
});

test('old v1 admin sessions are no longer accepted', async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const v1 = `v1.${exp}.${await hmac(SESSION_SECRET, `ds-session.v1.${exp}`)}`;
  assert.equal(await verifySession(v1, SESSION_SECRET), null);
});

/* ------------------------------------------------------------------ */
/* Named admins                                                        */
/* ------------------------------------------------------------------ */

test('a named admin signs in, sees everything, and the shared admin login then stops working', async () => {
  const shared = await sharedAdmin();
  let res = await post(shared, { role: 'admin', name: 'Nora', loginId: 'nora', password: ADMIN_PW });
  assert.equal(res.status, 200);
  const [admin] = (await res.json()).users;
  assert.equal(admin.role, 'admin');
  assert.equal(admin.name, 'Nora');
  assert.match(admin.id, /^adm-/);

  // the shared admin's open session no longer counts, and the site password no longer signs in
  assert.equal((await dataGet(req('/api/data', shared))).status, 401);
  res = await login('', SITE_PASSWORD);
  assert.equal(sessionFrom(res), undefined);
  assert.equal(errorOf(res), 'shared-off');

  // the named admin signs in as an admin with their own identity
  res = await login('NORA', ADMIN_PW);
  const cookie = sessionFrom(res);
  assert.ok(cookie);
  assert.deepEqual(await verifySession(cookie.split('=')[1], SESSION_SECRET), { role: 'admin', userId: admin.id, version: parseData(driveText).users[0].ver });
  res = await dataGet(req('/api/data', cookie));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).me.role, 'admin');
  assert.equal((await usersGet(req('/api/users', cookie))).status, 200);
});

test('ALLOW_SITE_PASSWORD_LOGIN=1 lets the shared admin login back in (emergency)', async () => {
  await post(await sharedAdmin(), { role: 'admin', name: 'Nora', loginId: 'nora', password: ADMIN_PW });
  process.env.ALLOW_SITE_PASSWORD_LOGIN = '1';
  const cookie = sessionFrom(await login('admin', SITE_PASSWORD));
  assert.ok(cookie);
  assert.equal((await dataGet(req('/api/data', cookie))).status, 200);
});

test('a removed or changed named admin is signed out everywhere, including admin-only APIs', async () => {
  const shared = await sharedAdmin();
  const a = (await (await post(shared, { role: 'admin', name: 'Nora', loginId: 'nora', password: ADMIN_PW })).json()).users[0];
  const nora = sessionFrom(await login('nora', ADMIN_PW));
  const b = (await (await post(nora, { role: 'admin', name: 'Aziz', loginId: 'aziz', password: 'Roti-Canai-Banjir-3' })).json()).users.find((u) => u.loginId === 'aziz');
  const aziz = sessionFrom(await login('aziz', 'Roti-Canai-Banjir-3'));

  // an admin can't remove their own login
  assert.equal((await usersDelete(req(`/api/users?id=${a.id}`, nora, { method: 'DELETE' }))).status, 409);
  // Aziz removes Nora: her session stops working on every admin API
  assert.equal((await usersDelete(req(`/api/users?id=${a.id}`, aziz, { method: 'DELETE' }))).status, 200);
  assert.equal((await dataGet(req('/api/data', nora))).status, 401);
  assert.equal((await usersGet(req('/api/users', nora))).status, 401);
  assert.equal((await leadInboxGet(req('/api/lead-inbox', nora))).status, 401);
  assert.equal((await dataGet(req('/api/data', aziz))).status, 200);
  assert.ok(b.id);
});

test('a salesperson session never counts as an admin, and admin logins need a name', async () => {
  const shared = await sharedAdmin();
  assert.equal((await post(shared, { role: 'admin', loginId: 'nora', password: ADMIN_PW })).status, 400);
  await post(shared, { id: 'sp1', loginId: 'ija', password: SALES_PW });
  const sales = sessionFrom(await login('ija', SALES_PW));
  assert.equal((await usersGet(req('/api/users', sales))).status, 403);
  assert.equal((await post(sales, { role: 'admin', name: 'Me', loginId: 'boss', password: ADMIN_PW })).status, 403);
  // a salesperson's login can't be turned into an admin by reusing its id
  assert.equal((await post(shared, { id: 'sp1', role: 'admin', name: 'Ija', loginId: 'ija', password: ADMIN_PW })).status, 409);
});

/* ------------------------------------------------------------------ */
/* Rate limits                                                         */
/* ------------------------------------------------------------------ */

test(`after ${MAX_PER_LOGIN} failed attempts on a login ID, the next one is blocked even with the right password`, async () => {
  useRedis();
  await post(await sharedAdmin(), { id: 'sp1', loginId: 'ija', password: SALES_PW });
  for (let i = 0; i < MAX_PER_LOGIN; i++) assert.equal(errorOf(await login('ija', `wrong-${i}`, `198.51.100.${i}`)), '1');
  const res = await login('ija', SALES_PW, '198.51.100.99'); // the 11th attempt
  assert.equal(sessionFrom(res), undefined);
  assert.equal(errorOf(res), 'locked');
  // other logins are not affected
  assert.ok(sessionFrom(await login('', SITE_PASSWORD, '198.51.100.100')));
});

test(`after ${MAX_PER_IP} failed attempts from one IP, that IP is blocked`, async () => {
  useRedis();
  for (let i = 0; i < MAX_PER_IP; i++) await login(`user${i}`, 'wrong-password', '192.0.2.50');
  assert.equal(errorOf(await login('', SITE_PASSWORD, '192.0.2.50')), 'locked');
  assert.ok(sessionFrom(await login('', SITE_PASSWORD, '192.0.2.51')));
});

test('a successful sign-in clears the login ID count; no Redis or a Redis outage never locks anyone out', async () => {
  useRedis();
  await post(await sharedAdmin(), { id: 'sp1', loginId: 'ija', password: SALES_PW });
  for (let i = 0; i < MAX_PER_LOGIN - 1; i++) await login('ija', 'wrong', `198.51.100.${i}`);
  assert.ok(sessionFrom(await login('ija', SALES_PW)));
  assert.equal(redis.has('ds:login-fail:id:ija'), false);

  process.env.KV_REST_API_TOKEN = 'a-bad-token'; // the store refuses every call
  for (let i = 0; i < MAX_PER_LOGIN + 2; i++) await login('ija', 'wrong', `198.51.100.${i}`);
  assert.ok(sessionFrom(await login('ija', SALES_PW)));
});

/* ------------------------------------------------------------------ */
/* Password policy                                                     */
/* ------------------------------------------------------------------ */

test('new passwords must be 10+ characters, not common, and not contain the login ID', () => {
  assert.match(passwordProblem('short1!', 'ija'), /at least 10/);
  for (const weak of ['password123', 'Password2026!', 'sayang12345', 'malaysia2026', '1234567890', 'aaaaaaaaaaaa', 'DokterSolar1!']) {
    assert.ok(passwordProblem(weak, 'ija'), weak);
  }
  assert.match(passwordProblem('ija-solar-2026', 'ija'), /login ID/);
  assert.equal(passwordProblem(SALES_PW, 'ija'), null);
  assert.equal(passwordProblem('correct horse battery', 'ija'), null);
});

/* ------------------------------------------------------------------ */
/* Audit trail                                                         */
/* ------------------------------------------------------------------ */

import { applyChanges } from '../server/data-merge.mjs';
import { POST as dataPost } from '../api/data.js';

const proj = (id, salespersonId, updatedAt = '2026-12-01T00:00:00.000Z', extra = {}) => ({ id, salespersonId, updatedAt, ...extra });

test('saves record who made them (set by the server), and deletions record who and when', () => {
  let d = applyChanges(emptyData(), { upsert: [proj('a', 'sp1', undefined, { updatedBy: 'someone-else' })] }, '2026-12-01T01:00:00.000Z', 'ija');
  assert.equal(d.projects[0].updatedBy, 'ija'); // whatever the app sent is replaced
  d = applyChanges(d, { remove: ['a'] }, '2026-12-02T00:00:00.000Z', 'nora');
  assert.deepEqual(d.deletedBy, { a: { by: 'nora', at: '2026-12-02T00:00:00.000Z' } });
  // survives a round trip through the file; a later re-creation clears the deletion record
  d = parseData(JSON.stringify(d));
  assert.equal(d.deletedBy.a.by, 'nora');
  d = applyChanges(d, { upsert: [proj('a', 'sp1', '2026-12-03T00:00:00.000Z')] }, '2026-12-03T00:00:01.000Z', 'ija');
  assert.equal(d.deletedBy, undefined);
  assert.equal(d.projects[0].updatedBy, 'ija');
});

test('the data API stamps the login ID, and never sends the deletion record to the app', async () => {
  const shared = await sharedAdmin();
  await post(shared, { id: 'sp1', loginId: 'ija', password: SALES_PW });
  const sales = sessionFrom(await login('ija', SALES_PW));
  await dataPost(req('/api/data', sales, { method: 'POST', body: JSON.stringify({ upsert: [proj('a', 'sp1')] }) }));
  await dataPost(req('/api/data', shared, { method: 'POST', body: JSON.stringify({ upsert: [proj('b', 'sp2')] }) }));
  await dataPost(req('/api/data', shared, { method: 'POST', body: JSON.stringify({ remove: ['b'] }) }));
  const stored = parseData(driveText);
  assert.equal(stored.projects.find((x) => x.id === 'a').updatedBy, 'ija');
  assert.equal(stored.deletedBy.b.by, 'admin');

  for (const who of [sales, shared]) {
    const body = await (await dataGet(req('/api/data', who))).json();
    assert.equal('deletedBy' in body, false);
  }
  const mine = await (await dataGet(req('/api/data', sales))).json();
  assert.equal(mine.projects[0].updatedBy, 'ija');
});
