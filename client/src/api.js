export async function planJourney(body) {
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { preferences: data.preferences });
  return data;
}

export async function getHealth() {
  const res = await fetch('/api/health');
  return res.json();
}
