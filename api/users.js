// Vercel Function: logins (admin only).
//   GET    /api/users  → { users: [{ id, loginId, hasPassword, role, name }] }   (never the password hashes)
//   POST   /api/users  { id?, loginId, password?, role?, name? } → create or change a login
//            - a salesperson's login: id = their id from Settings → Sales team (role 'sales', the default)
//            - a named admin: role 'admin' and a name; leave id out to create one
//   DELETE /api/users?id=…  → remove a login
// Changing a login ID or password signs that person out everywhere. Once any named admin exists,
// the shared "admin + site password" login stops working (see server/auth.mjs sharedAdminAllowed).
// Stored in the Google Drive data file (server/data-merge.mjs).
import { driveConfig, readFile, writeFile } from '../server/drive-store.mjs';
import { parseData } from '../server/data-merge.mjs';
import { findLogin, validLoginId } from '../server/access.mjs';
import { SIGNED_OUT, json, sessionOf, stillValid } from '../server/auth.mjs';
import { passwordProblem } from '../server/password-policy.mjs';
import { b64url, hashPassword } from '../server/session.mjs';

async function setup(request) {
  const me = await sessionOf(request);
  if (!me) return { res: json(401, SIGNED_OUT) };
  if (me.role !== 'admin') return { res: json(403, { error: 'Only an admin can manage logins.' }) };
  let cfg;
  try {
    cfg = driveConfig();
  } catch (err) {
    return { res: json(500, { error: err.message }) };
  }
  if (!cfg) return { res: json(503, { error: 'Logins need Google Drive storage to be set up.' }) };
  return { cfg, me };
}

const listOf = (users) => users.map((u) => ({ id: u.id, loginId: u.loginId, hasPassword: !!u.hash, role: u.role === 'admin' ? 'admin' : 'sales', name: u.name ?? '' }));
const newVersion = () => b64url(crypto.getRandomValues(new Uint8Array(9)));
const newAdminId = () => `adm-${b64url(crypto.getRandomValues(new Uint8Array(6)))}`;

export async function GET(request) {
  const { res, cfg, me } = await setup(request);
  if (res) return res;
  try {
    const data = parseData(await readFile(cfg));
    if (!stillValid(me, data)) return json(401, SIGNED_OUT);
    return json(200, { users: listOf(data.users) });
  } catch (err) {
    return json(502, { error: err.message });
  }
}

export async function POST(request) {
  const { res, cfg, me } = await setup(request);
  if (res) return res;
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Bad request.' });
  }
  const role = body?.role === 'admin' ? 'admin' : 'sales';
  let id = String(body?.id ?? '');
  const loginId = String(body?.loginId ?? '').trim();
  const name = String(body?.name ?? '').trim().slice(0, 80);
  const password = body?.password == null || body.password === '' ? null : String(body.password);
  if (!id && role === 'sales') return json(400, { error: 'Missing salesperson.' });
  if (role === 'admin' && !name) return json(400, { error: 'Give the admin a name.' });
  const bad = validLoginId(loginId);
  if (bad) return json(400, { error: bad });
  if (password != null) {
    const problem = passwordProblem(password, loginId);
    if (problem) return json(400, { error: problem });
  }

  try {
    const data = parseData(await readFile(cfg));
    if (!stillValid(me, data)) return json(401, SIGNED_OUT);
    if (!id) id = newAdminId();
    const taken = findLogin(data.users, loginId);
    if (taken && taken.id !== id) return json(409, { error: `Login ID "${loginId}" is already used by someone else.` });
    const existing = data.users.find((u) => u.id === id);
    if (existing && (existing.role === 'admin') !== (role === 'admin')) return json(409, { error: 'That login belongs to someone else.' });
    if (!existing && password == null) return json(400, { error: 'Set a password for the new login.' });

    const changedId = !existing || existing.loginId !== loginId;
    const user = { ...(existing ?? { id }), loginId, ...(role === 'admin' ? { role, name } : {}) };
    if (password != null) Object.assign(user, await hashPassword(password));
    if (changedId || password != null) user.ver = newVersion(); // signs them out everywhere
    data.users = [...data.users.filter((u) => u.id !== id), user];
    await writeFile(cfg, JSON.stringify(data));
    return json(200, { users: listOf(data.users) });
  } catch (err) {
    return json(502, { error: err.message });
  }
}

export async function DELETE(request) {
  const { res, cfg, me } = await setup(request);
  if (res) return res;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json(400, { error: 'Missing login.' });
  try {
    const data = parseData(await readFile(cfg));
    if (!stillValid(me, data)) return json(401, SIGNED_OUT);
    if (id === me.userId) return json(409, { error: "You can't remove your own login. Ask another admin." });
    data.users = data.users.filter((u) => u.id !== id);
    await writeFile(cfg, JSON.stringify(data));
    return json(200, { users: listOf(data.users) });
  } catch (err) {
    return json(502, { error: err.message });
  }
}
