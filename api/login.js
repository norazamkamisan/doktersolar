// Vercel Function: sign in.  POST /api/login  (form: loginId, password, next)
//   - A login ID from the Google Drive data file: a named admin (role 'admin') or a salesperson.
//   - Login ID empty or "admin": the shared site password (SITE_PASSWORD) → admin, only while no
//     named admin login exists (or ALLOW_SITE_PASSWORD_LOGIN=1 is set as an emergency way back in).
// Failed attempts are limited per login ID and per IP (server/rate-limit.mjs).
// Sets the session cookie and redirects; wrong details go back to /login?error=….
import { driveConfig, readFile } from '../server/drive-store.mjs';
import { parseData } from '../server/data-merge.mjs';
import { findLogin } from '../server/access.mjs';
import { sharedAdminAllowed } from '../server/auth.mjs';
import { clearFailures, clientIp, isLimited, recordFailure, redisConfig } from '../server/rate-limit.mjs';
import { createSession, passwordMatches, safeNext, sessionCookie, sessionSecret, verifyPassword } from '../server/session.mjs';

const FAILED_LOGIN_DELAY_MS = 800; // slows down password guessing

const redirect = (location, extra = {}) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store', ...extra } });

async function back(dest, reason = '1') {
  await new Promise((r) => setTimeout(r, FAILED_LOGIN_DELAY_MS));
  return redirect(`/login?error=${reason}&next=${encodeURIComponent(dest)}`);
}

function storeConfig() {
  try {
    return driveConfig();
  } catch {
    return null;
  }
}

export async function POST(request) {
  const secret = sessionSecret();
  if (!secret) return new Response('Login is not configured (SESSION_SECRET is missing).', { status: 503 });
  let form;
  try {
    form = await request.formData();
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  const dest = safeNext(form.get('next'));
  const loginId = String(form.get('loginId') ?? '').trim();
  const password = String(form.get('password') ?? '');
  const shared = !loginId || loginId.toLowerCase() === 'admin';

  const limits = redisConfig();
  const ip = clientIp(request);
  if (await isLimited(limits, loginId, ip)) return back(dest, 'locked');
  const fail = async () => {
    await recordFailure(limits, loginId, ip);
    return back(dest);
  };
  const signIn = async (who) => {
    await clearFailures(limits, loginId);
    return redirect(dest, { 'Set-Cookie': sessionCookie(await createSession(secret, who)) });
  };

  const cfg = storeConfig();
  let data = null;
  if (cfg) {
    try {
      data = parseData(await readFile(cfg));
    } catch {
      // the emergency shared login works even when the data store can't be read
      if (!(shared && process.env.ALLOW_SITE_PASSWORD_LOGIN === '1')) return back(dest, 'unavailable');
    }
  }

  if (shared) {
    const sitePassword = process.env.SITE_PASSWORD;
    if (!sitePassword || !(await passwordMatches(password, sitePassword))) return fail();
    if (data && !sharedAdminAllowed(data)) return back(dest, 'shared-off');
    return signIn({ role: 'admin' });
  }

  const user = data ? findLogin(data.users, loginId) : null;
  if (!user || !(await verifyPassword(password, user))) return fail();
  return signIn({ role: user.role === 'admin' ? 'admin' : 'sales', userId: user.id, version: user.ver });
}

export function GET() {
  return new Response('Method not allowed', { status: 405 });
}
