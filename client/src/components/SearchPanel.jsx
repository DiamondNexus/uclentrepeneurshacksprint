import { useState } from 'react';

const EXAMPLES = [
  'Walking home from UCL to Angel late at night alone, I want well-lit, busy streets',
  'Cycle from Brixton to Bank, I prefer proper cycle lanes and avoiding main roads',
  'From Liverpool Street to Canary Wharf by tube, avoid any disruptions',
  'King’s Cross to Covent Garden in a wheelchair, step-free please',
];

export default function SearchPanel({ onSubmit, loading, userLocation, onToggleLocation, locationError }) {
  const [query, setQuery] = useState('');

  const submit = (q = query) => {
    if (!q.trim() || loading) return;
    setQuery(q);
    onSubmit(q);
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="rounded-2xl border border-slate-200 bg-white shadow-sm focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100"
      >
        <label htmlFor="query" className="sr-only">
          Where do you want to go?
        </label>
        <textarea
          id="query"
          rows={3}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Where are you going, and what matters to you? e.g. “Walk from Euston to Soho tonight, well-lit streets please”"
          className="block w-full resize-none rounded-t-2xl bg-transparent px-4 pt-3 text-[15px] text-slate-800 placeholder:text-slate-400 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2 px-3 pb-3">
          <button
            type="button"
            onClick={onToggleLocation}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
              userLocation ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-100'
            }`}
            title="Use your device location as the starting point when you don't name one"
          >
            <span aria-hidden>📍</span>
            {userLocation ? 'Using your location' : 'Use my location'}
          </button>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {loading ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Planning…
              </>
            ) : (
              'Find routes'
            )}
          </button>
        </div>
      </form>
      {locationError && <p className="px-1 text-xs text-rose-600">{locationError}</p>}
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => submit(ex)}
            disabled={loading}
            className="rounded-full border border-slate-200 bg-white px-3 py-1 text-left text-xs text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
          >
            {ex}
          </button>
        ))}
      </div>
    </div>
  );
}
