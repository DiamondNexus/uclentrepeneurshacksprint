export default function PipelineTrace({ result }) {
  const { trace, dataSources, ai, context, explanation } = result;
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-slate-700">
        How this was worked out
        <span className="text-slate-400 transition group-open:rotate-180">⌄</span>
      </summary>
      <ol className="mt-3 space-y-1.5">
        {trace.map((s, i) => (
          <li key={s.step} className="flex items-center gap-2">
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${s.status === 'ok' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{i + 1}</span>
            <span className="flex-1 text-slate-700">
              {s.step}
              {i === 0 && <span className="text-slate-400"> · {ai.extraction === 'claude' ? 'Claude' : ai.extraction === 'user' ? 'your settings' : 'keyword rules'}</span>}
              {i === trace.length - 1 && <span className="text-slate-400"> · {ai.explanation === 'claude' ? 'Claude' : 'rules'}</span>}
            </span>
            <span className="tabular-nums text-slate-400">{s.ms} ms</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 font-semibold text-slate-700">Data sources</p>
      <ul className="mt-1.5 space-y-1">
        {dataSources.map((d) => (
          <li key={d.name} className="flex gap-2">
            <span className={d.status === 'ok' ? 'text-emerald-500' : d.status === 'partial' ? 'text-amber-500' : 'text-rose-500'}>●</span>
            <span className="text-slate-700">{d.name}</span>
            <span className="min-w-0 break-words text-slate-400">{d.detail}</span>
          </li>
        ))}
      </ul>
      {context.adjustments?.length > 0 && (
        <>
          <p className="mt-4 font-semibold text-slate-700">Adjustments for current conditions</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
            {context.adjustments.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
      {(explanation.caveats?.length > 0 || ai.errors?.length > 0) && (
        <>
          <p className="mt-4 font-semibold text-slate-700">Caveats</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
            {explanation.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
            {ai.errors.map((e) => (
              <li key={e} className="text-amber-700">AI step fell back to rules ({e})</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
