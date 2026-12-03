// Deterministic route evaluation: measures each route against crime, street and
// transport data. No AI here; these numbers are the evidence the LLM later explains.
import { lineLength, projector, resample, SegmentGrid } from '../lib/geo.js';
import { PERSONAL_SAFETY_CATEGORIES } from '../providers/police.js';

export const CRIME_RADIUS_M = 50; // crimes "on" a route: within this distance
const WAY_MATCH_M = 20; // a route sample is "on" an OSM way within this distance
const POI_RADIUS_M = 50;
const SAMPLE_STEP_M = 20;

const MAIN_ROADS = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link']);
const ACTIVE_STREETS = new Set([...MAIN_ROADS, 'tertiary', 'tertiary_link', 'pedestrian', 'living_street']);
const ISOLATED = new Set(['path', 'footway', 'track', 'bridleway', 'service', 'corridor', 'steps']);

function hasCycleInfra(tags) {
  if (tags.highway === 'cycleway') return true;
  if (tags.bicycle === 'designated') return true;
  for (const k of ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both']) {
    if (['lane', 'track', 'separate', 'share_busway', 'opposite_lane', 'opposite_track'].includes(tags[k])) return true;
  }
  return false;
}

/** Coordinates of the parts of a route that are travelled on foot / bike / by car. */
export function streetLevelParts(route) {
  if (route.mode !== 'transit') return [route.coords];
  return route.legs.filter((l) => ['walking', 'cycle'].includes(l.mode)).map((l) => l.coords).filter((c) => c.length > 1);
}

/**
 * @param {object} route   normalised route from a provider
 * @param {object} data    { crimes, ways, pois, disruptions }
 */
export function evaluateRoute(route, { crimes = [], ways = [], pois = [], disruptions = [] }) {
  const parts = streetLevelParts(route);
  const streetDistance = parts.reduce((s, c) => s + lineLength(c), 0);
  const refLat = route.coords[0][1];
  const proj = projector(refLat);

  // --- index the route and the OSM ways --------------------------------------------
  const routeGrid = new SegmentGrid(60);
  for (const coords of parts) {
    for (let i = 1; i < coords.length; i++) routeGrid.insert(proj.toXY(coords[i - 1]), proj.toXY(coords[i]), null);
  }
  const wayGrid = new SegmentGrid(40);
  for (const w of ways) {
    for (let i = 1; i < w.coords.length; i++) wayGrid.insert(proj.toXY(w.coords[i - 1]), proj.toXY(w.coords[i]), w);
  }

  // --- walk the route sample by sample --------------------------------------------
  const counts = { samples: 0, matched: 0, lit: 0, unlit: 0, main: 0, active: 0, isolated: 0, cycle: 0, busyNoInfra: 0 };
  const steps = new Set();
  const streetNames = new Map();
  const unlitPoints = [];
  for (const coords of parts) {
    const samples = resample(coords, SAMPLE_STEP_M);
    for (const p of samples) {
      counts.samples++;
      const hit = wayGrid.nearest(proj.toXY(p), WAY_MATCH_M);
      if (!hit) continue;
      counts.matched++;
      const t = hit.item.data.tags;
      if (t.lit === 'yes' || t.lit === '24/7' || t.lit === 'automatic') counts.lit++;
      else if (t.lit === 'no') {
        counts.unlit++;
        unlitPoints.push(p);
      }
      if (MAIN_ROADS.has(t.highway)) counts.main++;
      if (ACTIVE_STREETS.has(t.highway)) counts.active++;
      if (ISOLATED.has(t.highway)) counts.isolated++;
      const infra = hasCycleInfra(t);
      if (infra) counts.cycle++;
      if (MAIN_ROADS.has(t.highway) && !infra) counts.busyNoInfra++;
      if (t.highway === 'steps') steps.add(hit.item.data.id);
      if (t.name) streetNames.set(t.name, (streetNames.get(t.name) ?? 0) + 1);
    }
  }
  const frac = (n) => (counts.matched ? n / counts.matched : 0);

  // --- crimes near the route ----------------------------------------------------------
  const catCounts = {};
  const crimeStreets = {};
  const nearCrimes = [];
  let personal = 0;
  for (const c of crimes) {
    if (!routeGrid.nearest(proj.toXY([c.lng, c.lat]), CRIME_RADIUS_M)) continue;
    nearCrimes.push(c.id);
    catCounts[c.category] = (catCounts[c.category] ?? 0) + 1;
    if (PERSONAL_SAFETY_CATEGORIES.has(c.category)) {
      personal++;
      if (c.street) crimeStreets[c.street] = (crimeStreets[c.street] ?? 0) + 1;
    }
  }
  const km = Math.max(streetDistance / 1000, 0.2);

  // --- amenities near the route --------------------------------------------------------
  let poiCount = 0;
  let lateNight = 0;
  for (const poi of pois) {
    if (!routeGrid.nearest(proj.toXY([poi.lng, poi.lat]), POI_RADIUS_M)) continue;
    poiCount++;
    const oh = poi.tags?.opening_hours ?? '';
    if (oh === '24/7' || /(2[2-4]|0[0-4]):\d\d/.test(oh) || ['pub', 'bar', 'nightclub', 'fast_food', 'fuel'].includes(poi.kind)) lateNight++;
  }

  // --- public transport reliability ----------------------------------------------------
  let disruptedLines = [];
  let changes = null;
  let walkingSeconds = null;
  if (route.mode === 'transit') {
    const used = new Set(route.lines);
    disruptedLines = disruptions.filter((d) => used.has(d.id));
    const rides = route.legs.filter((l) => l.mode !== 'walking');
    changes = Math.max(0, rides.length - 1);
    walkingSeconds = route.legs.filter((l) => l.mode === 'walking').reduce((s, l) => s + l.duration, 0);
  }

  return {
    distance: Math.round(route.distance),
    duration: Math.round(route.duration),
    streetDistance: Math.round(streetDistance),
    crime: {
      total: nearCrimes.length,
      personalSafety: personal,
      personalSafetyPerKm: +(personal / km).toFixed(1),
      byCategory: Object.fromEntries(Object.entries(catCounts).sort((a, b) => b[1] - a[1])),
      hotspotStreets: Object.entries(crimeStreets).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([street, count]) => ({ street, count })),
      ids: nearCrimes,
    },
    lighting: {
      litFraction: +frac(counts.lit).toFixed(3),
      unlitFraction: +frac(counts.unlit).toFixed(3),
      unknownFraction: +(1 - frac(counts.lit) - frac(counts.unlit)).toFixed(3),
      unlitPoints: thin(unlitPoints, 150),
    },
    streets: {
      mainRoadFraction: +frac(counts.main).toFixed(3),
      activeStreetFraction: +frac(counts.active).toFixed(3),
      isolatedPathFraction: +frac(counts.isolated).toFixed(3),
      cycleInfraFraction: +frac(counts.cycle).toFixed(3),
      busyRoadNoCycleInfraFraction: +frac(counts.busyNoInfra).toFixed(3),
      steps: steps.size,
      mainStreets: [...streetNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n),
    },
    amenities: { count: poiCount, perKm: +(poiCount / km).toFixed(1), lateNight },
    transit: route.mode === 'transit' ? { changes, walkingMinutes: Math.round(walkingSeconds / 60), lines: route.lines, disruptedLines } : null,
    dataCoverage: { osmMatchedFraction: +(counts.samples ? counts.matched / counts.samples : 0).toFixed(3) },
  };
}

function thin(points, maxN) {
  if (points.length <= maxN) return points;
  const step = points.length / maxN;
  return Array.from({ length: maxN }, (_, i) => points[Math.floor(i * step)]);
}

