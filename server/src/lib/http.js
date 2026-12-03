import { config } from '../config.js';

const cache = new Map();
const CACHE_MAX = 500;

/**
 * fetch() wrapper: JSON parsing, timeout, User-Agent (required by OSM services)
 * and a small in-memory TTL cache so repeated queries don't hammer free APIs.
 */
export async function fetchJson(url, { method = 'GET', body, headers = {}, timeoutMs = 15000, ttlMs = 0 } = {}) {
  const key = ttlMs ? `${method} ${url} ${body ?? ''}` : null;
  if (key) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
  }
  const res = await fetch(url, {
    method,
    body,
    headers: { 'User-Agent': config.userAgent, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`HTTP ${res.status} from ${new URL(url).host}: ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  const value = await res.json();
  if (key) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expires: Date.now() + ttlMs });
  }
  return value;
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
