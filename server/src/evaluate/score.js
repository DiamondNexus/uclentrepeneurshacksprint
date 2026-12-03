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

/**
 * @param {Array<{id, metrics}>} routes  routes with metrics from evaluateRoute
 * @returns routes with { scores, overall, flags, rank }
 */
export function scoreRoutes(routes, prefs, context = {}) {
  const { weights, notes } = effectiveWeights(prefs, context);
  const minDuration = Math.min(...routes.map((r) => r.metrics.duration));
  const minCrime = Math.min(...routes.map((r) => r.metrics.crime.personalSafetyPerKm));

  const scored = routes.map((r) => {
    const m = r.metrics;
    const s = {};
    // Speed: relative to the fastest option (fastest = 100, 50% slower ≈ 67).
    s.speed = round((100 * minDuration) / Math.max(m.duration, 1));

    // Safety: mostly relative to the best alternative (+3 smoothing so tiny counts
    // don't produce big swings), blended with an absolute scale.
    const perKm = m.crime.personalSafetyPerKm;
    const rel = (100 * (minCrime + 3)) / (perKm + 3);
    const abs = 100 * Math.exp(-perKm / 40);
    s.safety = round(0.7 * rel + 0.3 * abs);

    // Lighting: lit = full credit, unknown = partial, explicitly unlit = none.
    s.lighting = round(100 * (m.lighting.litFraction + 0.4 * m.lighting.unknownFraction));

    // Busy/active streets: amenities (eyes on the street) + avoiding isolated paths.
    const poiScore = 100 * (1 - Math.exp(-m.amenities.perKm / 20));
    s.busyStreets = round(0.55 * poiScore + 0.25 * 100 * m.streets.activeStreetFraction + 0.2 * 100 * (1 - m.streets.isolatedPathFraction));

    s.cycleInfrastructure = round(70 * m.streets.cycleInfraFraction + 30 * (1 - m.streets.busyRoadNoCycleInfraFraction));
    s.quietRoads = round(100 * (1 - m.streets.mainRoadFraction));
    s.accessibility = round(100 - 35 * m.streets.steps);

    if (m.transit) {
      const sev = m.transit.disruptedLines.map((d) => (/severe|suspend|closed|part/i.test(d.severity) ? 70 : 35));
      s.reliability = round(100 - sev.reduce((a, b) => a + b, 0));
      s.simplicity = round(100 - 25 * m.transit.changes - Math.max(0, m.transit.walkingMinutes - 10) * 2);
    }

    let num = 0, den = 0;
    for (const [k, w] of Object.entries(weights)) {
      if (!w || s[k] === undefined) continue;
      num += w * s[k];
      den += w;
    }
    let overall = den ? num / den : s.speed;

    const flags = [];
    if (prefs.constraints?.stepFree && m.streets.steps > 0) {
      flags.push({ type: 'constraint', text: `Includes ${m.streets.steps} set(s) of steps` });
      overall -= 30;
    }
    const maxMin = prefs.constraints?.maxDurationMinutes;
    if (maxMin && m.duration / 60 > maxMin) {
      flags.push({ type: 'constraint', text: `Longer than your ${maxMin}-minute limit` });
      overall -= 15;
    }
    for (const d of m.transit?.disruptedLines ?? []) flags.push({ type: 'disruption', text: `${d.name}: ${d.severity}` });
    if (m.lighting.unlitFraction >= 0.15 && weights.lighting) flags.push({ type: 'warning', text: `${Math.round(m.lighting.unlitFraction * 100)}% on streets mapped as unlit` });
    if (m.streets.isolatedPathFraction >= 0.25 && weights.busyStreets) flags.push({ type: 'warning', text: `${Math.round(m.streets.isolatedPathFraction * 100)}% on footpaths or back alleys` });
    if (m.streets.busyRoadNoCycleInfraFraction >= 0.3 && prefs.mode === 'cycling') flags.push({ type: 'warning', text: `${Math.round(m.streets.busyRoadNoCycleInfraFraction * 100)}% on main roads without cycle lanes` });

    const visible = Object.fromEntries(Object.entries(s).filter(([k]) => DIMENSIONS[k].modes.includes(prefs.mode)));
    return { ...r, scores: visible, overall: round(overall), flags };
  });

  const order = [...scored].sort((a, b) => b.overall - a.overall || a.metrics.duration - b.metrics.duration);
  order.forEach((r, i) => (r.rank = i + 1));
  return { routes: scored, weights, notes };
}
