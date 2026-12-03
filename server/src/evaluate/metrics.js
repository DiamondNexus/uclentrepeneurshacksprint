// Deterministic route evaluation: measures each route against crime, street and
// transport data. No AI here; these numbers are the evidence the LLM later explains.
//
// Missing data is never reported as zero. Each evidence group carries
// `available` (did we get the data at all?) and, where relevant, coverage
// figures, so that scoring can say "unknown" instead of "safe".
import { inBbox, lineLength, projector, resample, SegmentGrid } from '../lib/geo.js';
import { PERSONAL_SAFETY_CATEGORIES } from '../providers/police.js';

export const CRIME_RADIUS_M = 50; // crimes "on" a route: within this distance
const WAY_MATCH_M = 20; // OSM ways considered alongside a route sample
const STEPS_MATCH_M = 6; // the route is only "on" steps if they're the very nearest way
const CYCLE_MATCH_M = 12;
const POI_RADIUS_M = 50;
const SAMPLE_STEP_M = 20;

const MAIN_ROADS = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link']);
// How "significant" a street is, used to decide what a route sample is really on when
// several ways are close by (e.g. a road and its separately mapped pavements).
const RANK = {
  trunk: 9, trunk_link: 9, primary: 9, primary_link: 9, secondary: 8, secondary_link: 8,
  tertiary: 7, tertiary_link: 7, pedestrian: 6, living_street: 6, unclassified: 5, residential: 5,
  service: 3, cycleway: 2, footway: 2, path: 1, bridleway: 1, track: 1, corridor: 1, steps: 0,
};
const ACTIVE = new Set([...MAIN_ROADS, 'tertiary', 'tertiary_link', 'pedestrian', 'living_street']);
const ISOLATED = new Set(['service', 'cycleway', 'footway', 'path', 'bridleway', 'track', 'corridor', 'steps']);
const LIT_YES = new Set(['yes', '24/7', 'automatic', 'sunset-sunrise', 'dusk-dawn', 'limited', 'interval']);

export function hasCycleInfra(tags) {
  if (tags.highway === 'cycleway') return true;
  if (tags.bicycle === 'designated') return true;
  for (const k of ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both']) {
    if (['lane', 'track', 'separate', 'share_busway', 'opposite_lane', 'opposite_track'].includes(tags[k])) return true;
  }
  return false;
}

/** A separately mapped pavement or crossing belongs to the street next to it. */
const isSidewalk = (t) => t.highway === 'footway' && ['sidewalk', 'crossing', 'traffic_island'].includes(t.footway);

/** Coordinates of the parts of a route that are travelled on foot / bike / by car. */
export function streetLevelParts(route) {
  if (route.mode !== 'transit') return [route.coords];
  return route.legs.filter((l) => ['walking', 'cycle'].includes(l.mode)).map((l) => l.coords).filter((c) => c.length > 1);
}

/**
 * @param {object} route  normalised route from a provider
 * @param {object} data
 *   crimes:      array, or null when crime data is unavailable
 *   crimeUncovered: bboxes [w,s,e,n] whose crime data could not be fetched
 *   osm:         { ways, pois } or null when OSM data is unavailable
 *   disruptions: array of disrupted TfL lines, or null when line status is unavailable
 */
export function evaluateRoute(route, { crimes = null, crimeUncovered = [], osm = null, disruptions = null } = {}) {
  const parts = streetLevelParts(route);
  const streetDistance = parts.reduce((s, c) => s + lineLength(c), 0);
  const proj = projector(route.coords[0][1]);
  const km = Math.max(streetDistance / 1000, 0.2);

  const routeGrid = new SegmentGrid(60);
  for (const coords of parts) {
    for (let i = 1; i < coords.length; i++) routeGrid.insert(proj.toXY(coords[i - 1]), proj.toXY(coords[i]), null);
  }
  const samples = parts.flatMap((c) => resample(c, SAMPLE_STEP_M));

  return {
    distance: Math.round(route.distance),
    duration: Math.round(route.duration),
    streetDistance: Math.round(streetDistance),
    crime: evaluateCrime({ crimes, crimeUncovered, routeGrid, samples, proj, km, hasStreetLegs: parts.length > 0 }),
    ...evaluateStreets({ osm, samples, routeGrid, proj, km }),
    transit: route.mode === 'transit' ? evaluateTransit(route, disruptions) : null,
  };
}

function evaluateCrime({ crimes, crimeUncovered, routeGrid, samples, proj, km, hasStreetLegs }) {
  if (!hasStreetLegs) return { available: false, reason: 'No walking or cycling on this route' };
  if (!crimes) return { available: false, reason: 'Crime data unavailable' };
  const uncoveredSamples = samples.filter((p) => crimeUncovered.some((b) => inBbox(p, b))).length;
  const complete = uncoveredSamples === 0;

  const catCounts = {};
  const crimeStreets = {};
  const ids = [];
  let personal = 0;
  for (const c of crimes) {
    if (!routeGrid.nearest(proj.toXY([c.lng, c.lat]), CRIME_RADIUS_M)) continue;
    ids.push(c.id);
    catCounts[c.category] = (catCounts[c.category] ?? 0) + 1;
    if (PERSONAL_SAFETY_CATEGORIES.has(c.category)) {
      personal++;
      if (c.street) crimeStreets[c.street] = (crimeStreets[c.street] ?? 0) + 1;
    }
  }
  return {
    available: true,
    complete,
    // fraction of the route whose surroundings had crime data
    coverage: +(samples.length ? 1 - uncoveredSamples / samples.length : 0).toFixed(3),
    total: ids.length,
    personalSafety: personal,
    personalSafetyPerKm: +(personal / km).toFixed(1),
    byCategory: Object.fromEntries(Object.entries(catCounts).sort((a, b) => b[1] - a[1])),
    hotspotStreets: Object.entries(crimeStreets).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([street, count]) => ({ street, count })),
    ids,
  };
}

function evaluateStreets({ osm, samples, routeGrid, proj, km }) {
  if (!osm) {
    const reason = 'OpenStreetMap data unavailable';
    return { lighting: { available: false, reason }, streets: { available: false, reason }, amenities: { available: false, reason } };
  }

  const wayGrid = new SegmentGrid(40);
  for (const w of osm.ways) {
    if (!(w.tags.highway in RANK)) continue;
    for (let i = 1; i < w.coords.length; i++) wayGrid.insert(proj.toXY(w.coords[i - 1]), proj.toXY(w.coords[i]), w);
  }

  const n = { matched: 0, lit: 0, unlit: 0, main: 0, active: 0, isolated: 0, cycle: 0, busyNoInfra: 0 };
  const steps = new Set();
  const streetNames = new Map();
  const unlitPoints = [];
  for (const p of samples) {
    const near = wayGrid.within(proj.toXY(p), WAY_MATCH_M);
    if (!near.length) continue;
    n.matched++;
    const tagsNear = near.map((x) => x.item.data.tags);

    // Lighting: lit if any adjacent way (road or pavement) is lit; unlit only if
    // something nearby is explicitly lit=no and nothing is lit; otherwise unknown.
    if (tagsNear.some((t) => LIT_YES.has(t.lit))) n.lit++;
    else if (tagsNear.some((t) => t.lit === 'no')) {
      n.unlit++;
      unlitPoints.push(p);
    }

    // What is this sample really on? The most significant nearby street, treating
    // pavements as part of their road.
    const main = near.map((x) => x.item.data.tags).sort((a, b) => rank(b) - rank(a))[0];
    if (MAIN_ROADS.has(main.highway)) n.main++;
    if (ACTIVE.has(main.highway)) n.active++;
    if (ISOLATED.has(main.highway) && !isSidewalk(main)) n.isolated++;
    if (main.name) streetNames.set(main.name, (streetNames.get(main.name) ?? 0) + 1);

    const infra = near.some((x) => x.dist <= CYCLE_MATCH_M && hasCycleInfra(x.item.data.tags));
    if (infra) n.cycle++;
    if (MAIN_ROADS.has(main.highway) && !infra) n.busyNoInfra++;

    if (near[0].item.data.tags.highway === 'steps' && near[0].dist <= STEPS_MATCH_M) steps.add(near[0].item.data.id);
  }

  const total = samples.length || 1;
  const ofMatched = (k) => +(n.matched ? n[k] / n.matched : 0).toFixed(3);
  const coverage = +(n.matched / total).toFixed(3);

  let poiCount = 0;
  let lateNight = 0;
  for (const poi of osm.pois) {
    if (!routeGrid.nearest(proj.toXY([poi.lng, poi.lat]), POI_RADIUS_M)) continue;
    poiCount++;
    const oh = poi.tags?.opening_hours ?? '';
    if (oh === '24/7' || /(2[2-4]|0[0-4]):\d\d/.test(oh) || ['pub', 'bar', 'nightclub', 'fast_food', 'fuel'].includes(poi.kind)) lateNight++;
  }

  return {
    lighting: {
      available: true,
      // fractions of the whole route; unknown includes stretches with no mapped street
      litFraction: +(n.lit / total).toFixed(3),
      unlitFraction: +(n.unlit / total).toFixed(3),
      unknownFraction: +(1 - (n.lit + n.unlit) / total).toFixed(3),
      knownFraction: +((n.lit + n.unlit) / total).toFixed(3),
      unlitPoints: thin(unlitPoints, 150),
    },
    streets: {
      available: true,
      coverage, // share of the route matched to a mapped street
      mainRoadFraction: ofMatched('main'),
      activeStreetFraction: ofMatched('active'),
      isolatedPathFraction: ofMatched('isolated'),
      cycleInfraFraction: ofMatched('cycle'),
      busyRoadNoCycleInfraFraction: ofMatched('busyNoInfra'),
      steps: steps.size,
      mainStreets: [...streetNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name),
    },
    amenities: { available: true, count: poiCount, perKm: +(poiCount / km).toFixed(1), lateNight },
  };
}

const rank = (t) => (isSidewalk(t) ? 4 : RANK[t.highway] ?? -1);

function evaluateTransit(route, disruptions) {
  const used = new Set(route.lines);
  const statusAvailable = Array.isArray(disruptions);
  const disruptedLines = statusAvailable ? disruptions.filter((d) => used.has(d.id)) : [];
  const legDisruptions = route.legs.filter((l) => l.isDisrupted || l.disruptions?.length).map((l) => ({ line: l.line ?? l.mode, details: l.disruptions }));
  const rides = route.legs.filter((l) => l.mode !== 'walking');
  return {
    changes: Math.max(0, rides.length - 1),
    walkingMinutes: Math.round(route.legs.filter((l) => l.mode === 'walking').reduce((s, l) => s + l.duration, 0) / 60),
    lines: route.lines,
    statusAvailable,
    disruptedLines,
    legDisruptions,
    stairs: route.stairs ?? null,
    stepFreeRequested: Boolean(route.stepFreeRequested),
  };
}

function thin(points, maxN) {
  if (points.length <= maxN) return points;
  const step = points.length / maxN;
  return Array.from({ length: maxN }, (_, i) => points[Math.floor(i * step)]);
}
