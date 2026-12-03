// Deterministic synthetic data for demo mode (WAYFINDER_DEMO=1).
// Everything is seeded from coordinates, so the same query always gives the same
// result, and overlapping routes see the same streets and crimes.
import { bbox, haversine, lineLength, padBbox, projector, resample } from '../lib/geo.js';

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let a = typeof seed === 'number' ? seed : hashStr(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, weighted) => {
  const total = weighted.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [v, w] of weighted) if ((x -= w) <= 0) return v;
  return weighted[weighted.length - 1][0];
};

const SPEED = { walking: 1.35, cycling: 4.2, driving: 6.5 }; // m/s, urban averages

/** A street-like (staircase) polyline from → [via] → to. */
export function mockRoute(from, to, mode, variant = 0, via = null) {
  const r = rng(`${from}|${to}|${variant}`);
  const proj = projector(from[1]);
  const anchors = [from, ...(via ? [via] : []), to].map(proj.toXY);
  const pts = [anchors[0]];
  for (let i = 1; i < anchors.length; i++) {
    const [ax, ay] = pts[pts.length - 1];
    const [bx, by] = anchors[i];
    const steps = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 160));
    let x = ax, y = ay;
    for (let k = 1; k <= steps; k++) {
      const tx = ax + ((bx - ax) * k) / steps + (k < steps ? (r() - 0.5) * 40 : 0);
      const ty = ay + ((by - ay) * k) / steps + (k < steps ? (r() - 0.5) * 40 : 0);
      // alternate axis first to look like a street grid
      if ((k + variant) % 2) { pts.push([tx, y]); } else { pts.push([x, ty]); }
      pts.push([tx, ty]);
      x = tx; y = ty;
    }
  }
  const coords = pts.map(proj.toLngLat);
  const distance = lineLength(coords);
  return { coords, distance, duration: distance / SPEED[mode], source: 'demo' };
}

export function mockCrimes(routes) {
  const box = padBbox(bbox(routes.map((r) => r.coords)), 300);
  const [w, s, e, n] = box;
  const r = rng(box.map((v) => v.toFixed(3)).join(','));
  const proj = projector((s + n) / 2);
  const cats = [
    ['anti-social-behaviour', 30], ['violent-crime', 22], ['theft-from-the-person', 10], ['other-theft', 12],
    ['shoplifting', 8], ['vehicle-crime', 6], ['burglary', 4], ['robbery', 4], ['public-order', 6], ['criminal-damage-arson', 4],
    ['drugs', 3], ['bicycle-theft', 3], ['possession-of-weapons', 1],
  ];
  const areaKm2 = (haversine([w, s], [e, s]) * haversine([w, s], [w, n])) / 1e6;
  const crimes = [];
  const hotspots = Array.from({ length: Math.max(3, Math.round(areaKm2 * 1.5)) }, () => [w + r() * (e - w), s + r() * (n - s), 20 + r() * 80]);
  let id = 1;
  for (const [lng, lat, count] of hotspots) {
    const [cx, cy] = proj.toXY([lng, lat]);
    for (let i = 0; i < count; i++) {
      const g = Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
      const g2 = Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
      const [x, y] = [cx + g * 140, cy + g2 * 140];
      const [clng, clat] = proj.toLngLat([x, y]);
      crimes.push({ id: id++, category: pick(r, cats), lng: clng, lat: clat, street: 'On or near a demo street' });
    }
  }
  const background = Math.round(areaKm2 * 120);
  for (let i = 0; i < background; i++) {
    crimes.push({ id: id++, category: pick(r, cats), lng: w + r() * (e - w), lat: s + r() * (n - s), street: 'On or near a demo street' });
  }
  return crimes;
}

/** Chop routes into ~120 m "ways" with location-seeded tags, plus POIs. */
export function mockOsm(routes) {
  const ways = [];
  const pois = [];
  const seen = new Set();
  let poiId = 1;
  for (const route of routes) {
    const pts = resample(route.coords, 120);
    for (let i = 1; i < pts.length; i++) {
      const mid = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2];
      const key = `${mid[0].toFixed(3)},${mid[1].toFixed(3)}`; // ~70-110 m cells
      const r = rng(key);
      const highway = pick(r, [['residential', 30], ['tertiary', 15], ['secondary', 12], ['primary', 10], ['footway', 10], ['path', 6], ['cycleway', 5], ['service', 6], ['pedestrian', 4], ['steps', 2]]);
      const major = ['primary', 'secondary', 'tertiary', 'pedestrian'].includes(highway);
      const isolated = ['path', 'footway', 'service', 'steps'].includes(highway);
      const lit = r() < (major ? 0.95 : isolated ? 0.35 : 0.75) ? 'yes' : r() < 0.5 ? 'no' : undefined;
      const tags = { highway };
      if (!['footway', 'path', 'service', 'steps', 'cycleway'].includes(highway)) tags.name = demoStreetName(key, major);
      if (lit) tags.lit = lit;
      if (highway === 'cycleway' || (major && r() < 0.35)) tags.cycleway = highway === 'cycleway' ? undefined : pick(r, [['lane', 2], ['track', 1]]);
      if (highway === 'cycleway') tags.bicycle = 'designated';
      if (major) tags.maxspeed = '20 mph';
      ways.push({ id: hashStr(key + i), tags, coords: [pts[i - 1], pts[i]] });

      if (seen.has(key)) continue;
      seen.add(key);
      const nPoi = major ? Math.floor(r() * 6) : r() < 0.2 ? 1 : 0;
      for (let k = 0; k < nPoi; k++) {
        const kind = pick(r, [['shop', 5], ['cafe', 3], ['restaurant', 3], ['pub', 2], ['fast_food', 2], ['pharmacy', 1], ['bank', 1]]);
        pois.push({ id: poiId++, lng: mid[0] + (r() - 0.5) * 0.0006, lat: mid[1] + (r() - 0.5) * 0.0004, kind, name: '', tags: { opening_hours: r() < 0.3 ? '24/7' : 'Mo-Su 08:00-22:00' } });
      }
    }
  }
  return { ways, pois };
}

const STREET_A = ['Gower', 'Tavistock', 'Calthorpe', 'Amwell', 'Myddelton', 'Penton', 'Northdown', 'Caledonian', 'Chalton', 'Argyle', 'Judd', 'Marchmont', 'Coptic', 'Doughty', 'Lamb’s Conduit', 'Exmouth', 'Rosebery', 'Goswell', 'Baron', 'Cloudesley'];
const STREET_B = ['Street', 'Road', 'Place', 'Square', 'Lane', 'Row', 'Gardens', 'Terrace'];
const MAJOR = ['Euston Road', 'Pentonville Road', 'Gray’s Inn Road', 'King’s Cross Road', 'Upper Street', 'Theobalds Road', 'Farringdon Road', 'Holborn', 'City Road', 'Southampton Row'];
function demoStreetName(key, major) {
  // Snap to a coarser grid so neighbouring segments share a street name.
  const [lng, lat] = key.split(',').map(Number);
  const r = rng(`${(lng * 300).toFixed(0)},${(lat * 300).toFixed(0)}`);
  return major ? MAJOR[Math.floor(r() * MAJOR.length)] : `${STREET_A[Math.floor(r() * STREET_A.length)]} ${STREET_B[Math.floor(r() * STREET_B.length)]}`;
}

const DEMO_LINES = [
  ['victoria', 'Victoria'], ['northern', 'Northern'], ['central', 'Central'], ['piccadilly', 'Piccadilly'],
  ['jubilee', 'Jubilee'], ['elizabeth', 'Elizabeth line'], ['metropolitan', 'Metropolitan'],
];

export function mockLineStatus() {
  return [
    { id: 'northern', name: 'Northern', mode: 'tube', severity: 'Minor Delays', description: 'Northern Line: Minor delays due to an earlier signal failure at Camden Town. (Demo data)' },
    { id: 'central', name: 'Central', mode: 'tube', severity: 'Severe Delays', description: 'Central Line: Severe delays due to a train cancellation. (Demo data)' },
  ];
}

export function mockTransitRoutes(from, to) {
  const r = rng(`${from}|${to}|transit`);
  const total = haversine(from, to);
  return [0, 1, 2].map((v) => {
    const [lineId, lineName] = DEMO_LINES[Math.floor(r() * DEMO_LINES.length)];
    const walk1 = mockRoute(from, offsetToward(from, to, 0.12 + v * 0.03, v), 'walking', v);
    const ride = mockRoute(walk1.coords.at(-1), offsetToward(to, from, 0.1 + v * 0.02, -v), 'walking', v + 7);
    const walk2 = mockRoute(ride.coords.at(-1), to, 'walking', v + 3);
    const rideDur = ride.distance / 9 + 120;
    const legs = [
      { mode: 'walking', line: null, lineIds: [], summary: `Walk to ${lineName} station`, duration: walk1.duration, coords: walk1.coords, disruptions: [] },
      { mode: lineId === 'elizabeth' ? 'elizabeth-line' : 'tube', line: lineName, lineIds: [lineId], summary: `${lineName} line towards destination`, duration: rideDur, coords: ride.coords, disruptions: [] },
      { mode: 'walking', line: null, lineIds: [], summary: 'Walk to destination', duration: walk2.duration, coords: walk2.coords, disruptions: [] },
    ];
    const coords = legs.flatMap((l) => l.coords);
    return {
      id: `r${v + 1}`,
      mode: 'transit',
      coords,
      distance: lineLength(coords) || total,
      duration: legs.reduce((s, l) => s + l.duration, 0) + 180,
      legs,
      lines: [lineId],
      source: 'demo',
    };
  });
}

function offsetToward(a, b, frac, wobble) {
  return [a[0] + (b[0] - a[0]) * frac + wobble * 0.002, a[1] + (b[1] - a[1]) * frac + wobble * 0.001];
}
