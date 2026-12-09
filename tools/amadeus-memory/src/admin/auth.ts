import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { createMiddleware } from 'hono/factory';
import { getSignedCookie, setSignedCookie } from 'hono/cookie';

/** @summary Generate independent, process-lifetime credentials once per service startup. */
export function createAdminCredentials() {
  return { token: randomBytes(32).toString('hex'), lanToken: randomBytes(32).toString('hex'), signingKey: randomBytes(32).toString('hex') };
}

export type AdminAuth = ReturnType<typeof createAdminCredentials> & { publicOrigin?: string; lanOrigin?: string };
const lifetime = 7 * 24 * 60 * 60;
const cookieName = 'amadeus_admin';

/** @summary Authenticate every admin route; only GET / exchanges a URL token for a signed cookie. */
export function createAdminAuth(port: number, {token, lanToken, signingKey, publicOrigin, lanOrigin}: AdminAuth) {
  const local = new URL('http://127.0.0.1:' + port);
  const remote = publicOrigin ? new URL(publicOrigin) : undefined;
  if (remote && (remote.protocol !== 'https:' || remote.origin !== publicOrigin || remote.host === local.host))
    throw new Error('ADMIN_PUBLIC_ORIGIN must be a distinct HTTPS origin without a trailing slash.');
  const lan = lanOrigin ? new URL(lanOrigin) : undefined;
  if (lan && (lan.protocol !== 'http:' || lan.origin !== lanOrigin || lan.port !== String(port) ||
      !isIPv4(lan.hostname) || !/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(lan.hostname) ||
      lan.host === remote?.host))
    throw new Error('Invalid private LAN origin.');
  const expected = Buffer.from(token, 'hex'), expectedLan = Buffer.from(lanToken, 'hex');

  return createMiddleware(async (c, next) => {
    const host = c.req.header('Host');
    const origin = host === local.host ? local : remote && host === remote.host ? remote : lan && host === lan.host ? lan : undefined;
    const requestOrigin = c.req.header('Origin');
    const fetchSite = c.req.header('Sec-Fetch-Site');
    const publicRequest = origin === remote && remote !== undefined;
    // Public HTTPS terminates at Cloudflare. Never derive an allowed host from forwarded headers.
    if (!origin || (publicRequest && c.req.header('X-Forwarded-Proto') !== 'https') ||
        (requestOrigin !== undefined && requestOrigin !== origin.origin) ||
        (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none'))
      return c.text('Forbidden', 403);

    const name = publicRequest ? '__Host-' + cookieName : cookieName;
    const tokens = c.req.queries('token');
    if (tokens !== undefined) {
      if (c.req.method !== 'GET' || c.req.path !== '/' || tokens.length !== 1 ||
          !/^[0-9a-f]{64}$/.test(tokens[0]) ||
          !timingSafeEqual(Buffer.from(tokens[0], 'hex'), origin === lan ? expectedLan : expected))
        return c.text('Unauthorized', 401);
      const expires = Math.floor(Date.now() / 1000) + lifetime;
      await setSignedCookie(c, name, origin.origin + '|' + expires, signingKey, {
        httpOnly: true, secure: publicRequest, sameSite: 'Strict', path: '/', maxAge: lifetime,
      });
      return c.redirect('/', 303);
    }

    // A signed, origin-bound expiry is checked on the server, not just by the browser.
    const value = await getSignedCookie(c, signingKey, name).catch(() => undefined);
    const prefix = origin.origin + '|';
    if (!value || !value.startsWith(prefix)) return c.text('Unauthorized', 401);
    const expires = Number(value.slice(prefix.length));
    if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000))
      return c.text('Unauthorized', 401);
    // All admin mutations are POSTs; require exact Origin even from non-browser clients.
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && requestOrigin !== origin.origin)
      return c.text('Forbidden', 403);
    await next();
  });
}
