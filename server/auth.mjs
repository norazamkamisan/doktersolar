// Works out who is calling an API function from the session cookie (see server/session.mjs).
import { readCookie, sessionSecret, verifySession } from './session.mjs';
import { driveConfig, readFile } from './drive-store.mjs';
import { parseData } from './data-merge.mjs';

export const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

/** The signed-in user from the cookie, or null. Salespeople still need checking against the data file (`stillValid`). */
export async function sessionOf(request) {
  const secret = sessionSecret();
  // Local development (`vercel dev` without a secret) is open, as the middleware leaves it.
  if (!secret) return { role: 'admin', userId: '', version: '' };
  return verifySession(readCookie(request), secret);
}

/**
 * Whether the shared "admin + site password" login may be used: only while no named admin login
 * exists, unless ALLOW_SITE_PASSWORD_LOGIN=1 is set in Vercel as an emergency way back in.
 */
export const sharedAdminAllowed = (data) => !(data.users ?? []).some((u) => u.role === 'admin') || process.env.ALLOW_SITE_PASSWORD_LOGIN === '1';

/**
 * A session ends when its login is removed or its password / login ID changes (named logins), or
 * once named admins exist (the shared admin login).
 */
export function stillValid(me, data) {
  if (!me) return false;
  if (me.role === 'admin' && !me.userId) return sharedAdminAllowed(data);
  const u = (data.users ?? []).find((x) => x.id === me.userId);
  if (!u || u.ver !== me.version) return false;
  return me.role === 'admin' ? u.role === 'admin' : u.role !== 'admin';
}

/**
 * The signed-in admin, checked against the data file (a removed named admin, or the shared login
 * once named admins exist, no longer counts). Returns null when not a current admin.
 */
export async function currentAdmin(request) {
  const me = await sessionOf(request);
  if (!me || me.role !== 'admin') return null;
  const cfg = driveConfig();
  if (!cfg) return me; // local development without Drive storage
  return stillValid(me, parseData(await readFile(cfg))) ? me : null;
}

/** Who made a change, for `updatedBy` and deletion records: the login ID, or "admin" for the shared login. */
export function whoIs(me, data) {
  if (!me?.userId) return 'admin';
  return (data.users ?? []).find((x) => x.id === me.userId)?.loginId || me.userId;
}

export const SIGNED_OUT = { error: 'Signed out. Reload the page to sign in again.' };
