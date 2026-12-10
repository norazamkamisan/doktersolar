// Limits on failed sign-in attempts, kept in Upstash Redis (added to the Vercel project from the
// Marketplace, which sets KV_REST_API_URL / KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL / _TOKEN).
//
// - 10 failed attempts per login ID and 30 per IP address in a 15-minute window. Past either
//   limit, sign-in is refused (even with the right password) until the window ends.
// - A successful sign-in clears that login ID's count (not the IP's).
// - No Redis configured: no limits (local development, or before the integration is added); the
//   fixed delay on failed attempts in api/login.js still applies.
// - Redis unreachable: sign-in is allowed, so an outage can't lock everyone out.
// Uses the Upstash REST API with fetch, so it needs no extra package.

export const WINDOW_SECONDS = 15 * 60;
export const MAX_PER_LOGIN = 10;
export const MAX_PER_IP = 30;

export function redisConfig(env = process.env) {
  const url = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

/** The caller's IP address as Vercel reports it. */
export function clientIp(request) {
  const h = request.headers;
  return (h.get('x-real-ip') || h.get('x-forwarded-for')?.split(',')[0] || '').trim() || 'unknown';
}

const keys = (loginId, ip) => ({
  login: `ds:login-fail:id:${String(loginId || 'admin').trim().toLowerCase()}`,
  ip: `ds:login-fail:ip:${ip}`,
});

async function pipeline(cfg, commands) {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Rate-limit store error (${res.status})`);
  const out = await res.json();
  return out.map((r) => {
    if (r?.error) throw new Error(`Rate-limit store error: ${r.error}`);
    return r?.result;
  });
}

/** Whether this attempt is over a limit. `null` config = no limits. */
export async function isLimited(cfg, loginId, ip) {
  if (!cfg) return false;
  const k = keys(loginId, ip);
  try {
    const [login, byIp] = await pipeline(cfg, [['GET', k.login], ['GET', k.ip]]);
    return Number(login ?? 0) >= MAX_PER_LOGIN || Number(byIp ?? 0) >= MAX_PER_IP;
  } catch (err) {
    console.warn('DokterSolar: login rate limit unavailable, allowing the attempt.', err.message);
    return false;
  }
}

/** Count a failed attempt against the login ID and the IP. */
export async function recordFailure(cfg, loginId, ip) {
  if (!cfg) return;
  const k = keys(loginId, ip);
  try {
    await pipeline(cfg, [
      ['INCR', k.login],
      ['EXPIRE', k.login, WINDOW_SECONDS, 'NX'],
      ['INCR', k.ip],
      ['EXPIRE', k.ip, WINDOW_SECONDS, 'NX'],
    ]);
  } catch (err) {
    console.warn('DokterSolar: could not record a failed login.', err.message);
  }
}

/** After a successful sign-in: clear the login ID's count. */
export async function clearFailures(cfg, loginId) {
  if (!cfg) return;
  try {
    await pipeline(cfg, [['DEL', keys(loginId, '').login]]);
  } catch {
    /* not important */
  }
}
