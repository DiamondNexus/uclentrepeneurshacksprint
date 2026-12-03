// CORS policy, driven by environment variables:
//
//   CORS_ORIGINS          Comma-separated allowed origins. Exact origins
//                         ("https://wayfinder.lovable.app") or a single leading
//                         subdomain wildcard ("https://*.lovable.app").
//   CORS_ALLOW_LOCALHOST  "1"/"0". Allow http(s)://localhost:* and 127.0.0.1:*.
//                         Defaults to on, except when NODE_ENV=production.
//
// A bare "*" is refused when NODE_ENV=production, so production never runs with
// unrestricted CORS. Requests from other origins get no CORS headers (the browser
// blocks them); same-origin and server-to-server calls are unaffected.
import cors from 'cors';

const bool = (v) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());
const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function corsSettings(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const allowLocalhost = env.CORS_ALLOW_LOCALHOST === undefined ? !production : bool(env.CORS_ALLOW_LOCALHOST);
  const entries = String(env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const warnings = [];
  let allowAll = false;
  const exact = new Set();
  const patterns = [];
  for (const e of entries) {
    if (e === '*') {
      if (production) warnings.push('CORS_ORIGINS="*" ignored: unrestricted CORS is not allowed in production');
      else allowAll = true;
      continue;
    }
    const m = /^(https?):\/\/\*\.([a-z0-9.-]+)(:\d+)?$/i.exec(e);
    if (m) {
      const host = m[2].replace(/\./g, '\\.');
      patterns.push(new RegExp(`^${m[1]}:\\/\\/[a-z0-9-]+(\\.[a-z0-9-]+)*\\.${host}${m[3] ?? ''}$`, 'i'));
    } else if (/^https?:\/\/[^/*\s]+$/i.test(e)) {
      exact.add(e.toLowerCase());
    } else {
      warnings.push(`CORS_ORIGINS entry ignored (not an origin): ${e}`);
    }
  }

  const isAllowed = (origin) => {
    if (!origin) return false;
    const o = origin.toLowerCase();
    return allowAll || exact.has(o) || patterns.some((re) => re.test(o)) || (allowLocalhost && LOCALHOST_RE.test(o));
  };
  return { isAllowed, allowLocalhost, allowAll, exact: [...exact], patterns: patterns.length, warnings };
}

export function corsMiddleware(env = process.env) {
  const settings = corsSettings(env);
  for (const w of settings.warnings) console.warn(`[cors] ${w}`);
  const middleware = cors({
    origin: (origin, cb) => cb(null, settings.isAllowed(origin)),
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
    credentials: false,
    maxAge: 600, // let browsers cache preflight results for 10 minutes
    optionsSuccessStatus: 204,
  });
  return { middleware, settings };
}
