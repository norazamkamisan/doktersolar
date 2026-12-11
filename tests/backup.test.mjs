// Daily backup (api/backup.js, server/backup.mjs) against fake Google APIs (no network).
// Run with: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { applyChanges, emptyData } from '../server/data-merge.mjs';
import { backupDate, KEEP } from '../server/backup.mjs';
import { GET as backupGet } from '../api/backup.js';
import middleware from '../middleware.js';

const SITE = 'https://doktersolar.example';
const CRON = 'cron-secret-for-tests';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

let dataText = '';
let files; // the owner's Drive as the app sees it (drive.file): id → { name, parents, appProperties, trashed, content }
let nextId;

const matches = (f, q) => {
  if (q.includes('trashed=false') && f.trashed) return false;
  for (const [, k, v] of q.matchAll(/key='(\w+)' and value='([^']*)'/g)) if (f.appProperties?.[k] !== v) return false;
  if (q.includes("mimeType='application/vnd.google-apps.folder'") && f.mimeType !== 'application/vnd.google-apps.folder') return false;
  return true;
};

beforeEach(() => {
  process.env.SITE_PASSWORD = 'site-password';
  process.env.CRON_SECRET = CRON;
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY = JSON.stringify({ client_email: 'robot@example.iam.gserviceaccount.com', private_key: privateKey });
  process.env.DRIVE_FILE_ID = 'file123';
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'client';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'client-secret';
  dataText = JSON.stringify({
    ...applyChanges(emptyData(), { upsert: [{ id: 'a', customerName: 'Lim', updatedAt: '2026-12-01T00:00:00.000Z' }] }),
    google: { refreshToken: 'REFRESH-TOKEN-SECRET', email: 'owner@example.com' },
  });
  files = new Map();
  nextId = 1;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'tok', expires_in: 3600 });
    // the data file, through the service account
    if (u.pathname.endsWith('/files/file123')) return new Response(dataText);
    if (u.pathname === '/drive/v3/files' && (init.method ?? 'GET') === 'GET') {
      const q = u.searchParams.get('q');
      return Response.json({ files: [...files.entries()].filter(([, f]) => matches(f, q)).map(([id, f]) => ({ id, name: f.name, appProperties: f.appProperties })) });
    }
    if (u.pathname === '/drive/v3/files' && init.method === 'POST') {
      const meta = JSON.parse(init.body);
      const id = `f${nextId++}`;
      files.set(id, { ...meta, trashed: false });
      return Response.json({ id });
    }
    const upload = u.pathname.match(/^\/upload\/drive\/v3\/files(?:\/(\w+))?$/);
    if (upload) {
      const [, metaPart, content] = String(init.body).match(/\r\n\r\n(\{.*?\})\r\n--\w+\r\nContent-Type: application\/json\r\n\r\n([\s\S]*)\r\n--\w+--$/);
      const id = upload[1] ?? `f${nextId++}`;
      files.set(id, { ...(files.get(id) ?? { trashed: false }), ...JSON.parse(metaPart), content });
      return Response.json({ id });
    }
    const patch = u.pathname.match(/^\/drive\/v3\/files\/(\w+)$/);
    if (patch && init.method === 'PATCH') {
      Object.assign(files.get(patch[1]), JSON.parse(init.body));
      return Response.json({ id: patch[1] });
    }
    return new Response('not found', { status: 404 });
  };
});

const run = (auth = `Bearer ${CRON}`) => backupGet(new Request(SITE + '/api/backup', { headers: auth ? { authorization: auth } : {} }));
const backups = () => [...files.values()].filter((f) => f.appProperties?.ds === 'backup');

test('only Vercel Cron (with CRON_SECRET) can run the backup', async () => {
  assert.equal((await run(null)).status, 401);
  assert.equal((await run('Bearer wrong')).status, 401);
  delete process.env.CRON_SECRET;
  assert.equal((await run()).status, 503);
  assert.equal(files.size, 0);
});

test('the middleware lets the cron through without a session; the function guards itself', async () => {
  const res = await middleware(new Request(SITE + '/api/backup'));
  assert.equal(res.headers.get('x-middleware-next'), '1');
});

test("saves today's copy in a DokterSolar backups folder, without the Google token", async () => {
  const res = await run();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.name, `doktersolar-data-${backupDate()}.json`);
  const folder = [...files.values()].find((f) => f.appProperties?.ds === 'backups');
  assert.equal(folder.name, 'DokterSolar backups');
  const [copy] = backups();
  assert.equal(copy.name, body.name);
  const saved = JSON.parse(copy.content);
  assert.equal(saved.projects[0].customerName, 'Lim');
  assert.equal('google' in saved, false);
  assert.doesNotMatch(copy.content, /REFRESH-TOKEN-SECRET/);

  // a second run the same day replaces that day's copy instead of adding another
  await run();
  assert.equal(backups().length, 1);
});

test(`keeps the newest ${KEEP} copies and moves older ones to the bin`, async () => {
  for (let d = 1; d <= KEEP + 4; d++) {
    const date = new Date(Date.UTC(2026, 9, d)).toISOString().slice(0, 10);
    files.set(`old${d}`, { name: `doktersolar-data-${date}.json`, appProperties: { ds: 'backup', dsDate: date }, trashed: false });
  }
  const res = await run();
  assert.equal((await res.json()).trashed, 5); // 34 old + today's = 35, keep 30
  const kept = backups().filter((f) => !f.trashed).map((f) => f.appProperties.dsDate).sort();
  assert.equal(kept.length, KEEP);
  assert.equal(kept.at(-1), backupDate());
  assert.equal(kept[0], '2026-10-06');
});

test('without the Google connection the backup reports why', async () => {
  dataText = JSON.stringify(emptyData());
  const res = await run();
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /Connect Google Drive/);
});
