// Serves the Wayfinder API inside the page: requests the UI makes to
// <anything>/api/health and <anything>/api/plan are answered by the real backend
// pipeline (server/src/pipeline.js) running in demo mode. Same JSON shapes and
// status codes as server/src/index.js; every other request goes to the network.
// @ts-expect-error plain JS module from the backend
import { planJourney } from '../server/src/pipeline.js';

const realFetch = window.fetch.bind(window);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.pathname.endsWith('/api/health')) {
    return json({ ok: true, demo: true, ai: false, model: null, ors: false });
  }
  if (url.pathname.endsWith('/api/plan') && (init?.method ?? 'GET').toUpperCase() === 'POST') {
    let body: { query?: unknown; userLocation?: { lat: number; lng: number }; preferences?: unknown } = {};
    try {
      body = JSON.parse(String(init?.body ?? '{}'));
    } catch {
      return json({ error: 'Invalid JSON' }, 400);
    }
    const { query, userLocation, preferences } = body;
    if (typeof query !== 'string' && !preferences) return json({ error: 'Send { query: "..." }' }, 400);
    if (typeof query === 'string' && query.length > 1000) return json({ error: 'Request is too long.' }, 400);
    const loc = userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng) ? userLocation : undefined;
    await new Promise((r) => setTimeout(r, 900)); // let the planning animation show briefly
    try {
      return json(await planJourney({ query, userLocation: loc, preferences }));
    } catch (err) {
      const e = err as { status?: number; message: string; preferences?: unknown };
      const status = e.status && e.status < 500 ? e.status : 500;
      if (status === 500) console.error(err);
      return json({ error: status === 500 ? `Something went wrong: ${e.message}` : e.message, preferences: e.preferences }, status);
    }
  }
  return realFetch(input, init);
};
