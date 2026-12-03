// Backend location. Empty = same origin (Vite proxy in dev, or served by the backend).
// For a separately hosted frontend set VITE_API_BASE_URL, e.g. https://wayfinder-api.example.com
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export async function planJourney(body) {
  const res = await fetch(`${API_BASE}/api/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { preferences: data.preferences });
  return data;
}

export async function getHealth() {
  const res = await fetch(`${API_BASE}/api/health`);
  return res.json();
}
