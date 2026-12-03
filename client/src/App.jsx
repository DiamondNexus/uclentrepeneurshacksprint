import { useEffect, useState } from 'react';
import { getHealth, planJourney } from './api.js';
import SearchPanel from './components/SearchPanel.jsx';
import PreferencesCard from './components/PreferencesCard.jsx';
import Recommendation from './components/Recommendation.jsx';
import RouteCard from './components/RouteCard.jsx';
import PipelineTrace from './components/PipelineTrace.jsx';
import RouteMap from './components/RouteMap.jsx';

const STEPS = ['Understanding your request', 'Finding places', 'Generating routes', 'Gathering crime, street & transport data', 'Evaluating routes', 'Explaining trade-offs'];

function LoadingSteps() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, STEPS.length - 1)), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <ol className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      {STEPS.map((s, k) => (
        <li key={s} className={`flex items-center gap-2 ${k > i ? 'text-slate-300' : k === i ? 'text-slate-800' : 'text-slate-500'}`}>
          {k < i ? <span className="text-emerald-500">✓</span> : k === i ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" /> : <span className="h-3 w-3 rounded-full border-2 border-slate-200" />}
          {s}
        </li>
      ))}
    </ol>
  );
}

export default function App() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState(null);
  const [health, setHealth] = useState(null);
  const [showCrimes, setShowCrimes] = useState(true);
  const [showUnlit, setShowUnlit] = useState(true);
  const [lastQuery, setLastQuery] = useState('');

  useEffect(() => {
    getHealth().then(setHealth).catch(() => setHealth({ ok: false }));
  }, []);

  const run = async (body) => {
    setLoading(true);
    setError(null);
    try {
      const data = await planJourney({ ...body, userLocation: userLocation ?? undefined });
      setResult(data);
      setSelectedId(data.explanation.recommendedRouteId);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleLocation = () => {
    if (userLocation) return setUserLocation(null);
    setLocationError(null);
    if (!navigator.geolocation) return setLocationError('Your browser does not support location.');
    navigator.geolocation.getCurrentPosition(
      (p) => setUserLocation({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setLocationError('Could not get your location. Name a starting point instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const explanationFor = (id) => result?.explanation.routes.find((r) => r.id === id);
  const sortedRoutes = result ? [...result.routes].sort((a, b) => a.rank - b.rank) : [];

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-50 text-slate-900 lg:flex-row lg:overflow-hidden">
      <aside className="scrollbar-thin flex w-full shrink-0 flex-col lg:h-full lg:w-[440px] lg:overflow-y-auto">
        <div className="space-y-4 p-4 sm:p-5">
          <header className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <img src="/favicon.svg" alt="" className="h-8 w-8" />
              <div>
                <h1 className="text-lg font-bold leading-tight tracking-tight">Wayfinder</h1>
                <p className="text-xs text-slate-500">London routes that fit how you travel</p>
              </div>
            </div>
            {health && (
              <div className="flex shrink-0 gap-1.5 whitespace-nowrap text-[10px] font-medium">
                {health.demo && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800" title="Synthetic data; external APIs are not called">Demo data</span>}
                <span className={`rounded-full px-2 py-0.5 ${health.ai ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`} title={health.ai ? health.model : 'Set ANTHROPIC_API_KEY to enable Claude'}>
                  {health.ai ? 'AI on' : 'AI off'}
                </span>
              </div>
            )}
          </header>

          <SearchPanel
            loading={loading}
            onSubmit={(q) => {
              setLastQuery(q);
              run({ query: q });
            }}
            userLocation={userLocation}
            onToggleLocation={toggleLocation}
            locationError={locationError}
          />

          {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
          {loading && !result && <LoadingSteps />}

          {result && (
            <div className={`space-y-4 transition ${loading ? 'pointer-events-none opacity-50' : ''}`}>
              <PreferencesCard result={result} loading={loading} onRerank={(preferences) => run({ query: lastQuery, preferences })} />
              <Recommendation explanation={result.explanation} ai={result.ai} />
              <div className="space-y-3">
                {sortedRoutes.map((r) => (
                  <RouteCard
                    key={r.id}
                    route={r}
                    mode={result.preferences.mode}
                    explanation={explanationFor(r.id)}
                    recommended={r.id === result.explanation.recommendedRouteId}
                    selected={r.id === selectedId}
                    onSelect={() => setSelectedId(r.id)}
                  />
                ))}
              </div>
              <PipelineTrace result={result} />
            </div>
          )}

          <footer className="pb-2 text-[11px] leading-relaxed text-slate-400">
            Wayfinder gives extra information to help you decide on a route. It can't guarantee your safety. Crime figures are recorded incidents for one recent month (Police.uk), not predictions of individual risk. Lighting and street data come from OpenStreetMap and may be incomplete.
          </footer>
        </div>
      </aside>

      <main className="relative h-[65vh] min-h-[360px] shrink-0 lg:h-full lg:flex-1 lg:shrink">
        <RouteMap result={result} selectedId={selectedId} onSelect={setSelectedId} showCrimes={showCrimes} showUnlit={showUnlit} />
        {result && result.preferences.mode !== 'driving' && (
          <div className="absolute right-3 top-3 z-[1000] space-y-1.5 rounded-xl bg-white/95 p-3 text-xs shadow-md backdrop-blur">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={showCrimes} onChange={(e) => setShowCrimes(e.target.checked)} className="accent-rose-600" />
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> {result.context.crimeMonth ? `Recorded crimes (${result.context.crimeMonth})` : 'Crime data unavailable'}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={showUnlit} onChange={(e) => setShowUnlit(e.target.checked)} className="accent-slate-900" />
              <span className="h-2.5 w-2.5 rounded-full bg-slate-900" /> Unlit streets (selected route)
            </label>
          </div>
        )}
        {result && (
          <div className="absolute bottom-3 left-3 z-[1000] rounded-xl bg-white/95 px-3 py-2 text-xs text-slate-600 shadow-md">
            {result.context.isDark ? '🌙 Dark' : '☀️ Daylight'}
            {result.context.weather ? ` · ${result.context.weather.description}, ${Math.round(result.context.weather.temperature)}°C` : ' · weather unavailable'}
            {result.context.disruptions?.length > 0 && <span className="ml-2 text-amber-700">· {result.context.disruptions.length} line(s) disrupted</span>}
          </div>
        )}
      </main>
    </div>
  );
}
