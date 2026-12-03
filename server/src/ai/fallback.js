// Rule-based stand-ins for the two LLM steps, used when no Anthropic key is
// configured or the API call fails. They keep the app fully usable offline.
import { DEFAULT_PRIORITIES, DIMENSIONS } from '../evaluate/score.js';

const CLAUSE_END = /\s*(?:,(?!\s*-?\d)|\.(?!\d)|[;!?]|\s-\s|\band\b|\bbut\b|\bavoid(?:ing)?\b|\bvia\b|\bplease\b|\bat night\b|\btonight\b|\blate\b|\balone\b|\bby myself\b|\bon my own\b|\bnow\b|\basap\b|\bquickly\b|\btoday\b|\btomorrow\b|\bafter\b|\bbefore\b|\bfor\b|\bthis (?:evening|morning|afternoon)\b|\bi want\b|\bi'?d\b|\bi'?m\b|\bprefer(?:ably)?\b|\busing\b|\bby (?:bike|tube|bus|car|train)\b|\bon (?:foot|my bike)\b|\bwith\b|\bin an? \b|\bin my\b|\bon an? \b|\bwhile\b|\bthat\b|\bwhich\b|\bif\b|\bin under\b|\bwithin\b|\bstep[- ]free\b)/i;
const LEAD = /^(?:the\s+)?/i;

function cleanPlace(s) {
  if (!s) return null;
  const cut = s.split(CLAUSE_END)[0].replace(LEAD, '').trim();
  return cut.length >= 2 ? cut : null;
}

export function extractPreferencesFallback(query) {
  const q = ` ${query.toLowerCase()} `;
  let origin = null;
  let destination = null;

  let m = /\bfrom\s+(.+?)\s+to\s+(.+)/i.exec(query);
  if (m) {
    origin = cleanPlace(m[1]);
    destination = cleanPlace(m[2]);
  } else if ((m = /.*\bto\s+(.+?)\s+from\s+(.+)/i.exec(query))) {
    destination = cleanPlace(m[1]);
    origin = cleanPlace(m[2]);
  } else if ((m = /^\s*(.+?)\s+(?:to|->|→)\s+(.+)/i.exec(query))) {
    origin = cleanPlace(m[1].replace(/^(?:walk|walking|cycle|cycling|ride|drive|driving|get|go|going|travel|route|directions)\s+(?:from\s+)?/i, ''));
    destination = cleanPlace(m[2]);
    if (origin && /^(?:i|me|we|walk|go|get|how|take|bring|show|need|want|please|can|could|what|which)\b/i.test(origin)) origin = null;
  } else if ((m = /\b(?:to|towards|reach)\s+(.+)/i.exec(query))) {
    destination = cleanPlace(m[1]);
  }
  if (origin && /^(?:here|my location|current location|where i am)$/i.test(origin)) origin = null;

  let mode = 'walking';
  if (/\b(walk|walking|on foot|stroll)\b/.test(q)) mode = 'walking';
  else if (/\b(cycl\w*|bike|biking|bicycle|ride my)\b/.test(q)) mode = 'cycling';
  else if (/\b(tube|bus|buses|train|trains|overground|underground|dlr|elizabeth line|public transport|commut\w*|transit)\b/.test(q)) mode = 'transit';
  else if (/\b(drive|driving|car|taxi)\b/.test(q)) mode = 'driving';

  const p = { ...DEFAULT_PRIORITIES, safety: mode === 'walking' || mode === 'cycling' ? 2 : 1 };
  const night = /\b(night|late|dark|evening|tonight|after (?:a|the) (?:party|club|pub)|midnight)\b/.test(q);
  const alone = /\b(alone|by myself|on my own|solo)\b/.test(q);
  if (/\b(safe|safety|secure|crime|sketchy|dodgy|unsafe|nervous|worried)/.test(q)) p.safety = 5;
  if (/\b(lit|lighting|light)\b/.test(q)) p.lighting = 5;
  if (/\b(busy|people around|populated|main streets?|crowded)\b/.test(q)) p.busyStreets = 4;
  if (/\b(quiet|calm|avoid(?:ing)? (?:the )?(?:main|busy|big) roads?|less traffic|traffic)\b/.test(q)) p.quietRoads = 4;
  if (/\b(cycle lanes?|bike lanes?|cycleways?|segregated|protected lanes?)\b/.test(q)) p.cycleInfrastructure = 5;
  if (/\b(fast|quick|hurry|asap|shortest|late for|rush)\b/.test(q)) p.speed = 5;
  if (/\b(disruption|delay|strike|reliable|closure)/.test(q)) p.reliability = 5;
  if (/\b(fewer changes|no changes|direct|less walking)\b/.test(q)) p.simplicity = 4;
  if (night || alone) {
    p.safety = Math.max(p.safety, 4);
    p.lighting = Math.max(p.lighting, 4);
    p.busyStreets = Math.max(p.busyStreets, 3);
  }
  const stepFree = /\b(step[- ]free|wheelchair|pram|buggy|stroller|mobility|crutches|no stairs|avoid stairs|luggage|suitcase)\b/.test(q);
  if (stepFree) p.accessibility = 5;
  const dur = /\b(?:under|within|less than|max(?:imum)?)\s+(\d{1,3})\s*(?:min|minutes)\b/.exec(q);

  return {
    origin,
    destination,
    mode,
    timeOfDay: night ? 'night' : /\bmorning\b/.test(q) ? 'morning' : 'now',
    priorities: p,
    constraints: { stepFree, maxDurationMinutes: dur ? Number(dur[1]) : null },
    summary: `You want to go ${destination ? `to ${destination}` : 'somewhere'}${origin ? ` from ${origin}` : ''} by ${mode === 'transit' ? 'public transport' : mode}.`,
  };
}

const mins = (s) => `${Math.round(s / 60)} min`;
const pct = (f) => `${Math.round(f * 100)}%`;

export function explainFallback({ preferences, routes, context = {} }) {
  const sorted = [...routes].sort((a, b) => a.rank - b.rank);
  const best = sorted[0];
  const fastest = [...routes].sort((a, b) => a.metrics.duration - b.metrics.duration)[0];
  const unscored = new Set((context.unscoredPriorities ?? []).map((u) => u.dimension));
  const topDims = Object.entries(preferences.weights ?? {})
    .filter(([k, w]) => w >= 4 && !unscored.has(k))
    .map(([k]) => DIMENSIONS[k]?.label.toLowerCase())
    .filter(Boolean);
  const crimeComparable = routes.filter((x) => x.metrics.crime.available && x.metrics.crime.complete);

  const usedLabels = new Set();
  const describe = (r) => {
    const m = r.metrics;
    const pros = [];
    const cons = [];
    if (r.id === fastest.id) pros.push(`Fastest option at ${mins(m.duration)}`);
    else cons.push(`${mins(m.duration - fastest.metrics.duration)} slower than the fastest`);
    if (preferences.mode !== 'driving') {
      if (!m.crime.available) cons.push(`No crime data (${m.crime.reason.toLowerCase()})`);
      else if (!m.crime.complete) cons.push(`Crime data missing for part of this route (at least ${m.crime.personalSafety} personal-safety incidents recorded)`);
      else if (crimeComparable.length > 1 && m.crime.personalSafetyPerKm === Math.min(...crimeComparable.map((x) => x.metrics.crime.personalSafetyPerKm)))
        pros.push(`Fewest recorded personal-safety incidents nearby (${m.crime.personalSafety})`);
      else cons.push(`${m.crime.personalSafety} personal-safety incidents recorded within 50 m last month`);
      if (m.lighting.available) {
        if (r.scores.lighting === null) cons.push(`Lighting unknown for ${pct(m.lighting.unknownFraction)} of the route`);
        else if (m.lighting.litFraction >= 0.7) pros.push(`${pct(m.lighting.litFraction)} of the route on streets mapped as lit`);
        if (m.lighting.unlitFraction >= 0.15) cons.push(`${pct(m.lighting.unlitFraction)} on streets mapped as unlit`);
      } else cons.push('No street-lighting data');
      if (m.streets.available && m.streets.isolatedPathFraction >= 0.25) cons.push(`${pct(m.streets.isolatedPathFraction)} on footpaths or alleys`);
      if (m.amenities.available && m.amenities.perKm >= 15) pros.push(`Lively: ${m.amenities.count} shops and venues along the way`);
    }
    if (preferences.mode === 'cycling' && m.streets.available) {
      if (m.streets.cycleInfraFraction >= 0.3) pros.push(`${pct(m.streets.cycleInfraFraction)} on cycle lanes or tracks`);
      if (m.streets.busyRoadNoCycleInfraFraction >= 0.2) cons.push(`${pct(m.streets.busyRoadNoCycleInfraFraction)} on main roads without cycle lanes`);
    }
    if (preferences.constraints?.stepFree && (r.scores.accessibility ?? 100) < 100) cons.push('Includes steps or stairs');
    if (m.transit) {
      const t = m.transit;
      if (t.disruptedLines.length || t.legDisruptions.length)
        cons.push(`Disruption: ${[...t.disruptedLines.map((d) => `${d.name} (${d.severity})`), ...t.legDisruptions.map((d) => d.line)].join(', ')}`);
      else if (t.statusAvailable) pros.push('No current disruptions reported on the lines used');
      else cons.push('Line status unavailable, so disruptions could not be checked');
      pros.push(`${t.changes} change(s), ${t.walkingMinutes} min walking`);
    }
    const via = m.streets.available ? m.streets.mainStreets.find((n) => !usedLabels.has(`Via ${n}`)) : null;
    const transitVia = m.transit?.lines.length ? r.legs.filter((l) => l.line).map((l) => l.line).join(' + ') : null;
    let label = r.id === fastest.id && r.id !== best.id ? 'Quickest' : transitVia ? transitVia : via ? `Via ${via}` : `Route ${r.id.slice(1)}`;
    if (usedLabels.has(label)) label = `${label} (${r.id.slice(1)})`;
    usedLabels.add(label);
    return { id: r.id, label, verdict: `Scores ${r.overall}/100 against the priorities that could be measured.`, pros, cons };
  };

  const caveats = ['Generated by the rule-based fallback (Claude was not used).'];
  for (const u of context.unscoredPriorities ?? []) caveats.push(`${u.label} could not be compared: ${u.reason.toLowerCase()}.`);
  for (const d of context.dataSources ?? []) if (!/: ok$/.test(d)) caveats.push(d);

  const lightingText = best.metrics.lighting.available && best.scores.lighting !== null && best.scores.lighting !== undefined ? `, with ${pct(best.metrics.lighting.litFraction)} of the route on streets mapped as lit` : '';
  const crimeText = best.metrics.crime.available && best.metrics.crime.complete ? ` and ${best.metrics.crime.personalSafety} personal-safety incidents recorded within 50 m last month` : '';
  const unscoredText = unscored.size ? ` Not enough data to compare ${[...context.unscoredPriorities].map((u) => u.label.toLowerCase()).join(', ')}.` : '';

  return {
    recommendedRouteId: best.id,
    headline: best.id === fastest.id ? 'The quickest route also fits your priorities best' : `Take a ${mins(best.metrics.duration - fastest.metrics.duration)} longer route that better fits your priorities`,
    summary: `Route ${best.id.slice(1)} scores highest (${best.overall}/100)${topDims.length ? ` once ${topDims.join(', ')} are weighted most` : ''}. It takes ${mins(best.metrics.duration)}${preferences.mode !== 'driving' ? lightingText + crimeText : ''}.${unscoredText}`,
    routes: routes.map(describe),
    tradeoffs: best.id === fastest.id ? 'No real trade-off: the fastest route also scores best on what could be measured.' : `You trade ${mins(best.metrics.duration - fastest.metrics.duration)} of extra travel time for a better match on ${topDims.join(', ') || 'your priorities'}.`,
    caveats,
  };
}
