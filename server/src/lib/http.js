import { config } from '../config.js';

const cache = new Map();
const CACHE_MAX = 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Per-host minimum spacing between requests (Nominatim's policy is max 1 req/s).
const MIN_INTERVAL_MS = { 'nominatim.openstreetmap.org': 1100, 'data.police.uk': 120 };
const lastRequestAt = new Map();
const hostQueues = new Map();

async function throttle(host) {
  const gap = MIN_INTERVAL_MS[host];
  if (!gap) return;
  const prev = hostQueues.get(host) ?? Promise.resolve();
  const mine = prev.then(async () => {
    const wait = (lastRequestAt.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt.set(host, Date.now());
  });
  hostQueues.set(host, mine.catch(() => {}));
  await mine;
}

export class HttpError extends Error {
  constructor(message, { status, host, retryable = false } = {}) {
    super(message);
    this.status = status;
    this.host = host;
    this.retryable = retryable;
  }
}

/**
 * fetch() wrapper: JSON parsing, timeout, User-Agent (required by OSM services),
 * per-host throttling, bounded retries for transient failures (429 / 502-504 /
 * network errors), and a small in-memory TTL cache so repeated queries don't
 * hammer free APIs. Responses that are not JSON (e.g. an HTML error page served
 * with HTTP 200) are treated as errors, never as data.
 */
export async function fetchJson(url, { method = 'GET', body, headers = {}, timeoutMs = 15000, ttlMs = 0, retries = 2 } = {}) {
  const key = ttlMs ? `${method} ${url} ${body ?? ''}` : null;
  if (key) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
  }
  const host = new URL(url).host;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttle(host);
    try {
      const value = await once(url, { method, body, headers, timeoutMs, host });
      if (key) {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(key, { value, expires: Date.now() + ttlMs });
      }
      return value;
    } catch (err) {
      lastErr = err;
      if (!err.retryable || attempt === retries) break;
      const backoff = err.retryAfterMs ?? 600 * 2 ** attempt;
      if (backoff > 5000) break; // e.g. a daily quota: don't stall the request
      await sleep(backoff);
    }
  }
  throw lastErr;
}

async function once(url, { method, body, headers, timeoutMs, host }) {
  let res;
  try {
    res = await fetch(url, {
      method,
      body,
      headers: { 'User-Agent': config.userAgent, Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000}s` : `connection failed (${err.cause?.code ?? err.message})`;
    throw new HttpError(`${host}: ${reason}`, { host, retryable: err.name !== 'TimeoutError' });
  }
  const text = await res.text();
  if (!res.ok) {
    const e = new HttpError(`${host}: HTTP ${res.status}${res.status === 429 ? ' (rate limited)' : ''} ${summarise(text)}`, {
      status: res.status,
      host,
      retryable: [429, 502, 503, 504].includes(res.status),
    });
    let ra = Number(res.headers.get('retry-after'));
    if (!ra) {
      try {
        ra = Number(JSON.parse(text).retry_after);
      } catch {
        /* not JSON */
      }
    }
    if (Number.isFinite(ra) && ra > 0) e.retryAfterMs = ra * 1000;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(`${host}: expected JSON but got ${res.headers.get('content-type') ?? 'unknown content'} ${summarise(text)}`, { status: res.status, host, retryable: true });
  }
}

function summarise(text) {
  const plain = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain ? `— ${plain.slice(0, 160)}` : '';
}

/** Run async fn over items with bounded concurrency. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
