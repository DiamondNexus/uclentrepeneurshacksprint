import { CRIME_LABEL, DIMENSION_LABEL, km, minutes, pct, routeColor, scoreTone } from '../format.js';

function ScoreRing({ value, color }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-12 w-12 shrink-0">
      <svg viewBox="0 0 44 44" className="h-12 w-12 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="#e2e8f0" strokeWidth="4" />
        <circle cx="22" cy="22" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums text-slate-800">{value}</span>
    </div>
  );
}

const FLAG_STYLE = {
  constraint: 'bg-rose-50 text-rose-700',
  disruption: 'bg-amber-50 text-amber-800',
  data: 'bg-sky-50 text-sky-800',
  warning: 'bg-slate-100 text-slate-600',
};

export default function RouteCard({ route, explanation, recommended, selected, onSelect, mode }) {
  const m = route.metrics;
  const color = routeColor(route.id);
  const topCrimes = m.crime.available ? Object.entries(m.crime.byCategory).slice(0, 3) : [];
  const na = <span className="font-normal italic text-slate-400">no data</span>;

  return (
    <article
      onClick={onSelect}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect()}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      className={`cursor-pointer rounded-2xl border bg-white p-4 shadow-sm transition ${
        selected ? 'border-transparent ring-2' : 'border-slate-200 hover:border-slate-300'
      }`}
      style={selected ? { '--tw-ring-color': color } : undefined}
    >
      <header className="flex items-center gap-3">
        <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold text-slate-900">{explanation?.label ?? `Route ${route.id.slice(1)}`}</h3>
            {recommended && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Best match</span>}
          </div>
          <p className="text-sm text-slate-500">
            <span className="font-semibold text-slate-800">{minutes(m.duration)}</span> · {km(m.distance)}
            {m.transit && ` · ${m.transit.changes} change${m.transit.changes === 1 ? '' : 's'}`}
          </p>
        </div>
        <ScoreRing value={route.overall} color={color} />
      </header>

      {explanation?.verdict && <p className="mt-3 text-sm text-slate-600">{explanation.verdict}</p>}

      {route.flags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {route.flags.map((f) => (
            <span key={f.text} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${FLAG_STYLE[f.type]}`}>
              {f.text}
            </span>
          ))}
        </div>
      )}

      {selected && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          <div className="space-y-1.5">
            {Object.entries(route.scores).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr_28px] items-center gap-2 text-xs">
                <span className="text-slate-500">{DIMENSION_LABEL[k]}</span>
                {v === null ? (
                  <span className="text-[11px] italic text-slate-400" title={route.missing?.[k]}>
                    no data
                  </span>
                ) : (
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${scoreTone(v)}`} style={{ width: `${v}%` }} />
                  </div>
                )}
                <span className="text-right tabular-nums text-slate-400">{v ?? '–'}</span>
              </div>
            ))}
          </div>

          {(explanation?.pros?.length > 0 || explanation?.cons?.length > 0) && (
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <ul className="space-y-1">
                {explanation.pros.map((p) => (
                  <li key={p} className="flex gap-1.5 text-slate-700">
                    <span className="text-emerald-500">✓</span>
                    {p}
                  </li>
                ))}
              </ul>
              <ul className="space-y-1">
                {explanation.cons.map((c) => (
                  <li key={c} className="flex gap-1.5 text-slate-700">
                    <span className="text-rose-500">✕</span>
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs">
            {mode !== 'driving' && (
              <>
                <div>
                  <dt className="text-slate-400">Personal-safety incidents ≤50 m</dt>
                  <dd className="font-semibold text-slate-800">
                    {m.crime.available ? (
                      <>
                        {!m.crime.complete && 'at least '}
                        {m.crime.personalSafety} <span className="font-normal text-slate-500">({m.crime.personalSafetyPerKm}/km)</span>
                      </>
                    ) : (
                      na
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Street lighting</dt>
                  <dd className="font-semibold text-slate-800">
                    {m.lighting.available ? (
                      <>
                        {pct(m.lighting.litFraction)} lit{' '}
                        <span className="font-normal text-slate-500">
                          · {pct(m.lighting.unlitFraction)} unlit · {pct(m.lighting.unknownFraction)} unknown
                        </span>
                      </>
                    ) : (
                      na
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Shops & venues nearby</dt>
                  <dd className="font-semibold text-slate-800">
                    {m.amenities.available ? (
                      <>
                        {m.amenities.count} <span className="font-normal text-slate-500">({m.amenities.lateNight} likely open late)</span>
                      </>
                    ) : (
                      na
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Footpaths / alleys</dt>
                  <dd className="font-semibold text-slate-800">{m.streets.available ? pct(m.streets.isolatedPathFraction) : na}</dd>
                </div>
              </>
            )}
            {mode === 'cycling' && (
              <div>
                <dt className="text-slate-400">On cycle lanes / tracks</dt>
                <dd className="font-semibold text-slate-800">{m.streets.available ? pct(m.streets.cycleInfraFraction) : na}</dd>
              </div>
            )}
            <div>
              <dt className="text-slate-400">On main roads</dt>
              <dd className="font-semibold text-slate-800">{m.streets.available ? pct(m.streets.mainRoadFraction) : na}</dd>
            </div>
            {m.streets.available && m.streets.steps > 0 && (
              <div>
                <dt className="text-slate-400">Steps</dt>
                <dd className="font-semibold text-slate-800">{m.streets.steps}</dd>
              </div>
            )}
          </dl>

          {topCrimes.length > 0 && mode !== 'driving' && (
            <p className="text-[11px] text-slate-500">
              Most common recorded nearby: {topCrimes.map(([c, n]) => `${CRIME_LABEL(c)} (${n})`).join(', ')}
            </p>
          )}

          {route.legs && (
            <ol className="space-y-1.5 border-l-2 border-slate-200 pl-3 text-xs">
              {route.legs.map((l, i) => (
                <li key={i} className="text-slate-600">
                  <span className="font-medium text-slate-800">{l.line ?? (l.mode === 'walking' ? 'Walk' : l.mode)}</span> · {minutes(l.duration)}
                  {l.summary && <span className="text-slate-500"> · {l.summary}</span>}
                  {l.disruptions?.map((d) => (
                    <p key={d} className="mt-0.5 text-amber-700">⚠ {d}</p>
                  ))}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </article>
  );
}
