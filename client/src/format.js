export const ROUTE_COLORS = ['#4f46e5', '#0891b2', '#d97706', '#db2777'];
export const routeColor = (id) => ROUTE_COLORS[(Number(id.slice(1)) - 1) % ROUTE_COLORS.length];

export const minutes = (s) => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
export const km = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
export const pct = (f) => `${Math.round(f * 100)}%`;

export const MODE_LABEL = { walking: 'Walking', cycling: 'Cycling', driving: 'Driving', transit: 'Public transport' };
export const MODE_ICON = { walking: '🚶', cycling: '🚲', driving: '🚗', transit: '🚇' };

export const DIMENSION_LABEL = {
  speed: 'Speed',
  safety: 'Safety (crime)',
  lighting: 'Street lighting',
  busyStreets: 'Busy streets',
  cycleInfrastructure: 'Cycle lanes',
  quietRoads: 'Avoids main roads',
  accessibility: 'Step-free',
  reliability: 'Reliability',
  simplicity: 'Fewer changes',
};

export const DIMENSION_MODES = {
  speed: ['walking', 'cycling', 'driving', 'transit'],
  safety: ['walking', 'cycling', 'transit'],
  lighting: ['walking', 'cycling', 'transit'],
  busyStreets: ['walking', 'cycling', 'transit'],
  cycleInfrastructure: ['cycling'],
  quietRoads: ['walking', 'cycling', 'driving'],
  accessibility: ['walking', 'transit'],
  reliability: ['transit'],
  simplicity: ['transit'],
};

export const CRIME_LABEL = (c) => c.replace(/-/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

export const scoreTone = (v) => (v >= 75 ? 'bg-emerald-500' : v >= 50 ? 'bg-amber-400' : 'bg-rose-500');
