// Turns raw route metrics + user preferences into transparent 0-100 scores.
// Every dimension is explainable from the metrics; weights come from the
// preferences the LLM (or the keyword fallback) extracted.

export const DIMENSIONS = {
  speed: { label: 'Speed', modes: ['walking', 'cycling', 'driving', 'transit'] },
  safety: { label: 'Safety (crime)', modes: ['walking', 'cycling', 'transit'] },
  lighting: { label: 'Street lighting', modes: ['walking', 'cycling', 'transit'] },
  busyStreets: { label: 'Busy, active streets', modes: ['walking', 'cycling', 'transit'] },
  cycleInfrastructure: { label: 'Cycle infrastructure', modes: ['cycling'] },
  quietRoads: { label: 'Avoids main roads', modes: ['walking', 'cycling', 'driving'] },
  accessibility: { label: 'Step-free', modes: ['walking', 'transit'] },
  reliability: { label: 'Service reliability', modes: ['transit'] },
  simplicity: { label: 'Fewer changes', modes: ['transit'] },
};

export const DEFAULT_PRIORITIES = {
  speed: 3, safety: 2, lighting: 1, busyStreets: 1, cycleInfrastructure: 2, quietRoads: 1, accessibility: 1, reliability: 3, simplicity: 2,
};

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(clamp(v));

/** Context-driven tweaks, e.g. lighting matters more after dark. */
export function effectiveWeights(prefs, context = {}) {
  const w = { ...DEFAULT_PRIORITIES, ...(prefs.priorities ?? {}) };
  const notes = [];
  const dark = context.isDark;
  if (dark && ['walking', 'cycling', 'transit'].includes(prefs.mode)) {
    w.lighting = Math.min(5, w.lighting + 1);
    w.safety = Math.min(5, w.safety + 1);
    notes.push('It is dark, so lighting and safety get extra weight.');
  }
  if (prefs.constraints?.stepFree) {
    w.accessibility = 5;
  }
  if (context.raining && prefs.mode === 'walking') {
    w.speed = Math.min(5, w.speed + 1);
    notes.push('It is raining, so shorter journeys are favoured slightly.');
  }
  for (const k of Object.keys(w)) if (!DIMENSIONS[k]?.modes.includes(prefs.mode)) w[k] = 0;
  return { weights: w, notes };
}

// Below this share of the route with known lighting, a lighting score would be a guess.
export const MIN_LIGHTING_KNOWN = 0.5;
export const MIN_STREET_COVERAGE = 0.5;

/**
 * Score each dimension 0-100, or null with a reason when the evidence is missing or
 * too thin. Null dimensions are left out of the overall score (never counted as 0
 * or 100) and are reported back so the UI and the explanation can say so.
 */
export function dimensionScores(m, { minDuration, minCrime, mode }) {
  const s = {};
  const missing = {};
  const unknown = (k, reason) => {
    s[k] = null;
    missing[k] = reason;
  };

  // Speed: relative to the fastest option (fastest = 100, 50% slower ≈ 67).
  s.speed = round((100 * minDuration) / Math.max(m.duration, 1));

  // Safety: mostly relative to the best alternative (+3 smoothing so tiny counts
  // don't produce big swings), blended with an absolute scale. Only scored when the
  // whole route had crime data: a partial count would look safer than it is.
  if (!m.crime.available) unknown('safety', m.crime.reason);
  else if (!m.crime.complete) unknown('safety', `Crime data missing for ${Math.round((1 - m.crime.coverage) * 100)}% of the route`);
  else {
    const perKm = m.crime.personalSafetyPerKm;
    s.safety = round(0.7 * ((100 * (minCrime + 3)) / (perKm + 3)) + 0.3 * 100 * Math.exp(-perKm / 40));
  }

  // Lighting: share of the *known* stretches that are lit; unknown earns nothing.
  if (!m.lighting.available) unknown('lighting', m.lighting.reason);
  else if (m.lighting.knownFraction < MIN_LIGHTING_KNOWN) unknown('lighting', `Lighting unknown for ${Math.round(m.lighting.unknownFraction * 100)}% of the route`);
  else s.lighting = round((100 * m.lighting.litFraction) / m.lighting.knownFraction);

  const streetsOk = m.streets.available && m.streets.coverage >= MIN_STREET_COVERAGE;
  const streetReason = !m.streets.available ? m.streets.reason : `Only ${Math.round(m.streets.coverage * 100)}% of the route matched to mapped streets`;
  if (!streetsOk) {
    for (const k of ['busyStreets', 'cycleInfrastructure', 'quietRoads']) unknown(k, streetReason);
  } else {
    // Busy/active streets: amenities (eyes on the street) + avoiding isolated paths.
    const poiScore = 100 * (1 - Math.exp(-m.amenities.perKm / 20));
    s.busyStreets = round(0.55 * poiScore + 0.25 * 100 * m.streets.activeStreetFraction + 0.2 * 100 * (1 - m.streets.isolatedPathFraction));
    s.cycleInfrastructure = round(70 * m.streets.cycleInfraFraction + 30 * (1 - m.streets.busyRoadNoCycleInfraFraction));
    s.quietRoads = round(100 * (1 - m.streets.mainRoadFraction));
  }

  // Step-free: OSM steps on the street parts, plus stairs TfL reports in stations.
  const stairs = (streetsOk ? m.streets.steps : 0) + (m.transit?.stairs ?? 0);
  if (mode === 'transit' && m.transit?.stepFreeRequested) s.accessibility = round(100 - 35 * stairs);
  else if (!streetsOk) unknown('accessibility', streetReason);
  else s.accessibility = round(100 - 35 * stairs);

  if (m.transit) {
    const t = m.transit;
    const fromStatus = t.disruptedLines.map((d) => (/severe|suspend|closed|part/i.test(d.severity) ? 70 : 35));
    const fromLegs = t.legDisruptions.length ? [35 * t.legDisruptions.length] : [];
    const penalty = [...fromStatus, ...fromLegs].reduce((a, b) => a + b, 0);
    if (!t.statusAvailable && !penalty) unknown('reliability', 'TfL line status unavailable');
    else s.reliability = round(100 - penalty);
    s.simplicity = round(100 - 25 * t.changes - Math.max(0, t.walkingMinutes - 10) * 2);
  }
  return { scores: s, missing };
}

/**
 * @param {Array<{id, metrics}>} routes  routes with metrics from evaluateRoute
 * @returns { routes: routes with { scores, missing, overall, flags, rank }, weights, notes, unscoredPriorities }
 */
export function scoreRoutes(routes, prefs, context = {}) {
  const { weights, notes } = effectiveWeights(prefs, context);
  const minDuration = Math.min(...routes.map((r) => r.metrics.duration));
  const crimeKnown = routes.filter((r) => r.metrics.crime.available && r.metrics.crime.complete);
  const minCrime = crimeKnown.length ? Math.min(...crimeKnown.map((r) => r.metrics.crime.personalSafetyPerKm)) : 0;

  const dims = routes.map((r) => dimensionScores(r.metrics, { minDuration, minCrime, mode: prefs.mode }));
  // Worst known value of each dimension across the alternatives. A route with no data
  // on a dimension that other routes *do* have data for is ranked on this worst case,
  // so missing data can never lift a route above better-evidenced alternatives.
  const worstKnown = {};
  for (const { scores } of dims) {
    for (const [k, v] of Object.entries(scores)) if (v !== null && v !== undefined) worstKnown[k] = Math.min(worstKnown[k] ?? 100, v);
  }

  const scored = routes.map((r, i) => {
    const m = r.metrics;
    const { scores: s, missing } = dims[i];

    // Weighted average. Dimensions unknown for every route are left out for all of them.
    let num = 0, den = 0;
    const assumedWorst = [];
    for (const [k, w] of Object.entries(weights)) {
      if (!w || s[k] === undefined) continue;
      let v = s[k];
      if (v === null) {
        if (worstKnown[k] === undefined) continue;
        v = worstKnown[k];
        assumedWorst.push(k);
      }
      num += w * v;
      den += w;
    }
    let overall = den ? num / den : s.speed;

    const flags = [];
    if (prefs.constraints?.stepFree && (s.accessibility ?? 100) < 100) {
      flags.push({ type: 'constraint', text: 'Includes steps or stairs' });
      overall -= 30;
    }
    const maxMin = prefs.constraints?.maxDurationMinutes;
    if (maxMin && m.duration / 60 > maxMin) {
      flags.push({ type: 'constraint', text: `Longer than your ${maxMin}-minute limit` });
      overall -= 15;
    }
    for (const d of m.transit?.disruptedLines ?? []) flags.push({ type: 'disruption', text: `${d.name}: ${d.severity}` });
    for (const d of m.transit?.legDisruptions ?? []) flags.push({ type: 'disruption', text: `Disruption reported on ${d.line}` });
    if (m.lighting.available && m.lighting.unlitFraction >= 0.15 && weights.lighting) flags.push({ type: 'warning', text: `${Math.round(m.lighting.unlitFraction * 100)}% on streets mapped as unlit` });
    if (m.streets.available && m.streets.isolatedPathFraction >= 0.25 && weights.busyStreets) flags.push({ type: 'warning', text: `${Math.round(m.streets.isolatedPathFraction * 100)}% on footpaths or back alleys` });
    if (m.streets.available && m.streets.busyRoadNoCycleInfraFraction >= 0.3 && prefs.mode === 'cycling') flags.push({ type: 'warning', text: `${Math.round(m.streets.busyRoadNoCycleInfraFraction * 100)}% on main roads without cycle lanes` });
    for (const [k, reason] of Object.entries(missing)) {
      if (weights[k] < 2) continue;
      const worst = assumedWorst.includes(k) ? '; ranked on the worst alternative' : '';
      flags.push({ type: 'data', text: `${DIMENSIONS[k].label}: no score (${reason.charAt(0).toLowerCase()}${reason.slice(1)}${worst})` });
    }

    const visible = Object.fromEntries(Object.entries(s).filter(([k]) => DIMENSIONS[k].modes.includes(prefs.mode)));
    return { ...r, scores: visible, missing, rankedOnWorstCase: assumedWorst, overall: round(overall), flags };
  });

  const order = [...scored].sort((a, b) => b.overall - a.overall || a.metrics.duration - b.metrics.duration);
  order.forEach((r, i) => (r.rank = i + 1));

  // Priorities the user cares about that couldn't be scored for any route.
  const unscoredPriorities = Object.entries(weights)
    .filter(([k, w]) => w >= 3 && scored.every((r) => r.scores[k] === null))
    .map(([k]) => ({ dimension: k, label: DIMENSIONS[k].label, reason: scored[0].missing[k] }));
  if (unscoredPriorities.length) notes.push(`Not enough data to compare routes on: ${unscoredPriorities.map((u) => u.label.toLowerCase()).join(', ')}.`);

  return { routes: scored, weights, notes, unscoredPriorities };
}
