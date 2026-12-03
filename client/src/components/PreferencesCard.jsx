import { useEffect, useState } from 'react';
import { DIMENSION_LABEL, DIMENSION_MODES, MODE_ICON, MODE_LABEL } from '../format.js';

const MODES = ['walking', 'cycling', 'transit', 'driving'];

export default function PreferencesCard({ result, onRerank, loading }) {
  const prefs = result.preferences;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(prefs);
  useEffect(() => {
    setDraft(prefs);
    setOpen(false);
  }, [prefs]);

  const dims = Object.keys(DIMENSION_LABEL).filter((k) => DIMENSION_MODES[k].includes(draft.mode));
  const top = Object.entries(prefs.weights)
    .filter(([, w]) => w >= 4)
    .map(([k]) => DIMENSION_LABEL[k]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">What I understood</p>
          <p className="mt-1 text-sm text-slate-700">
            <span className="font-medium text-slate-900">{result.origin.name}</span>
            <span className="mx-1.5 text-slate-400">→</span>
            <span className="font-medium text-slate-900">{result.destination.name}</span>
            <span className="ml-2 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
              {MODE_ICON[prefs.mode]} {MODE_LABEL[prefs.mode]}
            </span>
          </p>
          {top.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {top.map((t) => (
                <span key={t} className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                  {t}
                </span>
              ))}
              {prefs.constraints.stepFree && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">Step-free required</span>}
            </div>
          )}
        </div>
        <button onClick={() => setOpen((o) => !o)} className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50">
          {open ? 'Close' : 'Adjust'}
        </button>
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
            {MODES.map((m) => (
              <button
                key={m}
                onClick={() => setDraft({ ...draft, mode: m })}
                className={`rounded-lg py-1.5 text-xs font-medium transition ${draft.mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {MODE_ICON[m]} {m === 'transit' ? 'Transit' : MODE_LABEL[m]}
              </button>
            ))}
          </div>
          <div className="space-y-2.5">
            {dims.map((k) => (
              <label key={k} className="grid grid-cols-[120px_1fr_16px] items-center gap-3 text-xs text-slate-600">
                <span>{DIMENSION_LABEL[k]}</span>
                <input
                  type="range"
                  min={0}
                  max={5}
                  value={draft.priorities[k]}
                  onChange={(e) => setDraft({ ...draft, priorities: { ...draft.priorities, [k]: Number(e.target.value) } })}
                  className="accent-indigo-600"
                />
                <span className="text-right tabular-nums text-slate-400">{draft.priorities[k]}</span>
              </label>
            ))}
          </div>
          {['walking', 'transit'].includes(draft.mode) && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={draft.constraints.stepFree}
                onChange={(e) => setDraft({ ...draft, constraints: { ...draft.constraints, stepFree: e.target.checked } })}
                className="accent-indigo-600"
              />
              I need step-free access
            </label>
          )}
          <button
            disabled={loading}
            onClick={() => onRerank({ ...draft, origin: result.origin.source === 'device' ? null : prefs.origin })}
            className="w-full rounded-full bg-slate-900 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:bg-slate-300"
          >
            {loading ? 'Updating…' : 'Update routes'}
          </button>
        </div>
      )}
    </section>
  );
}
