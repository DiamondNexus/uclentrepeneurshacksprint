export default function Recommendation({ explanation, ai }) {
  return (
    <section className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-4 text-white shadow-md">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-200">Recommendation</p>
        <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-indigo-100">
          {ai.explanation === 'claude' ? '✨ Claude analysis' : 'Rule-based summary'}
        </span>
      </div>
      <h2 className="mt-1.5 text-lg font-semibold leading-snug">{explanation.headline}</h2>
      <p className="mt-2 text-sm leading-relaxed text-indigo-50">{explanation.summary}</p>
      {explanation.tradeoffs && (
        <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs leading-relaxed text-indigo-50">
          <span className="font-semibold text-white">Trade-off: </span>
          {explanation.tradeoffs}
        </p>
      )}
    </section>
  );
}
