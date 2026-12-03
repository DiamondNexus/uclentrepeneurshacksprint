import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { useMutation, useQuery, type UseQueryResult } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowRight, Bike, Bus, Car, CheckCircle2, CircleDashed, Clock, Compass, Database,
  Footprints, Loader2, LocateFixed, Moon, RotateCcw, Route as RouteIcon, Search, Settings2, Sparkles, Sun, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  ApiError, DEFAULT_API_BASE, DIMENSION_LABELS, fmtDistance, fmtDuration, getHealth, planJourney,
  type Dimension, type Health, type Mode, type PlanRequest, type PlanResponse, type Preferences, type Route,
} from "@/lib/wayfinder-api";

const RouteMap = lazy(() => import("./RouteMap"));
const ROUTE_VARS = ["var(--route-1)", "var(--route-2)", "var(--route-3)", "var(--route-4)"];
const MODE_ICON: Record<Mode, typeof Footprints> = { walking: Footprints, cycling: Bike, driving: Car, transit: Bus };
const EXAMPLES = [
  "Walking home from UCL to Angel late at night alone, I want well-lit, busy streets",
  "Cycle from King's Cross to Shoreditch on quiet roads with bike lanes",
  "Fastest step-free way from Paddington to Canary Wharf",
];
const API_KEY = "wayfinder.apiBase";

export function Wayfinder() {
  const [apiBase, setApiBase] = useState(DEFAULT_API_BASE);
  useEffect(() => { const s = localStorage.getItem(API_KEY); if (s) setApiBase(s); }, []);
  const [query, setQuery] = useState("");
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const health = useQuery({ queryKey: ["health", apiBase], queryFn: () => getHealth(apiBase), retry: false, refetchInterval: 30_000 });

  const run = useMutation({
    mutationFn: (req: PlanRequest) => planJourney(apiBase, req),
    onMutate: () => setError(null),
    onSuccess: (p) => { setPlan(p); setDraft(p.preferences); setSelected(p.explanation.recommendedRouteId ?? [...p.routes].sort((a, b) => a.rank - b.rank)[0]?.id ?? null); },
    onError: (e) => {
      const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
      setError(err);
      if (err.preferences) setDraft(err.preferences);
    },
  });

  const submit = (q = query) => {
    if (!q.trim()) return;
    setQuery(q);
    run.mutate({ query: q.slice(0, 1000), ...(loc ? { userLocation: loc } : {}) });
  };
  const rerank = () => { if (draft) run.mutate({ preferences: draft, ...(query ? { query } : {}), ...(loc ? { userLocation: loc } : {}) }); };
  const locate = () => navigator.geolocation?.getCurrentPosition(
    (p) => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }); toast.success("Using your location as the start"); },
    () => toast.error("Couldn't get your location"),
  );
  const onSelect = useCallback((id: string) => setSelected(id), []);
  const ranked = useMemo(() => (plan ? [...plan.routes].sort((a, b) => a.rank - b.rank) : []), [plan]);
  const colorOf = (id: string) => ROUTE_VARS[Math.max(0, ranked.findIndex((r) => r.id === id)) % 4]!;

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ backgroundImage: "var(--gradient-hero)" }}>
      <header className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><Compass className="size-5" /></div>
          <span className="font-display text-xl font-semibold tracking-tight">Wayfinder</span>
        </div>
        <BackendStatus apiBase={apiBase} setApiBase={(v) => { setApiBase(v); localStorage.setItem(API_KEY, v); }} health={health} />
      </header>

      <section className="mx-auto max-w-[1500px] px-4 pb-6 sm:px-6">
        {!plan && <h1 className="mb-4 mt-4 max-w-3xl font-display text-3xl font-semibold leading-tight sm:text-5xl">Say where you're going.<br /><span className="text-primary">We'll explain the best way there.</span></h1>}
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="rounded-2xl border border-border bg-card/80 p-2 backdrop-blur-md" style={{ boxShadow: "var(--shadow-glow)" }}>
          <div className="flex items-start gap-2">
            <Search className="ml-2 mt-3 size-5 shrink-0 text-muted-foreground" />
            <textarea value={query} onChange={(e) => setQuery(e.target.value)} maxLength={1000} rows={2}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
              placeholder="e.g. Walking home from UCL to Angel late at night, I want well-lit busy streets"
              aria-label="Describe your journey"
              className="min-h-[52px] flex-1 resize-none bg-transparent py-2.5 text-base outline-hidden placeholder:text-muted-foreground sm:text-lg" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1">
            <button type="button" onClick={locate} className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-secondary", loc && "text-primary")}>
              <LocateFixed className="size-3.5" />{loc ? "Starting from your location" : "Use my location"}
            </button>
            <button type="submit" disabled={run.isPending || !query.trim()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50">
              {run.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}Plan journey
            </button>
          </div>
        </form>
        {!plan && !run.isPending && (
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLES.map((e) => <button key={e} onClick={() => submit(e)} className="rounded-full border border-border bg-secondary/60 px-3 py-1.5 text-left text-xs text-muted-foreground hover:text-foreground">{e}</button>)}
          </div>
        )}
        {error && <ErrorBanner error={error} onRetry={() => (draft && error.preferences ? rerank() : submit())} />}
      </section>

      {(plan || run.isPending) && (
        <main className="mx-auto grid max-w-[1500px] gap-4 px-4 pb-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="wf-map relative h-[380px] overflow-hidden rounded-2xl border border-border sm:h-[520px]">
              <ClientOnly fallback={<div className="h-full animate-pulse bg-muted" />}>
                <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
                  <RouteMap plan={plan} selectedId={selected} onSelect={onSelect} />
                </Suspense>
              </ClientOnly>
              {run.isPending && <PlanningOverlay />}
              {plan && <MapLegend plan={plan} />}
            </div>
            {plan && (
              <div className="grid gap-3 sm:grid-cols-2">
                {ranked.map((r) => <RouteCard key={r.id} route={r} plan={plan} color={colorOf(r.id)} selected={r.id === selected} onClick={() => setSelected(r.id)} />)}
              </div>
            )}
            {plan && <ExplanationPanel plan={plan} selected={selected} colorOf={colorOf} />}
          </div>
          <aside className="flex min-w-0 flex-col gap-4">
            {plan && <ContextPanel plan={plan} />}
            {draft && <PreferencePanel draft={draft} setDraft={setDraft} onApply={rerank} onReset={() => plan && setDraft(plan.preferences)} busy={run.isPending} scored={plan ? new Set(plan.routes.flatMap((r) => Object.keys(r.scores) as Dimension[])) : undefined} />}
            {plan && <DataPanel plan={plan} />}
          </aside>
        </main>
      )}
    </div>
  );
}

function BackendStatus({ apiBase, setApiBase, health }: { apiBase: string; setApiBase: (v: string) => void; health: UseQueryResult<Health> }) {
  const [val, setVal] = useState(apiBase);
  useEffect(() => setVal(apiBase), [apiBase]);
  const h = health.data;
  return (
    <Popover>
      <PopoverTrigger className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs">
        <span className={cn("size-2 rounded-full", health.isLoading ? "bg-muted-foreground" : h ? "bg-success" : "bg-destructive")} />
        {health.isLoading ? "Connecting…" : h ? (h.demo ? "Demo mode" : "Live data") : "Backend offline"}
        <Settings2 className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 text-sm">
        <div className="font-medium">Connection</div>
        <form onSubmit={(e) => { e.preventDefault(); setApiBase(val.trim()); }} className="flex gap-2">
          <Input value={val} onChange={(e) => setVal(e.target.value)} placeholder="http://localhost:8787" aria-label="Backend URL" />
          <button className="rounded-md bg-primary px-3 text-primary-foreground">Save</button>
        </form>
        {h ? (
          <ul className="space-y-1 text-xs text-muted-foreground">
            <li>Mode: <b className="text-foreground">{h.demo ? "Demo (synthetic data)" : "Live"}</b></li>
            <li>Language understanding: <b className="text-foreground">{h.ai ? h.model ?? "AI" : "Rules-based"}</b></li>
            <li>openrouteservice: <b className="text-foreground">{h.ors ? "configured" : "not configured"}</b></li>
          </ul>
        ) : !health.isLoading && (
          <p className="text-xs text-destructive">{health.error instanceof Error ? health.error.message : "Unavailable"}</p>
        )}
        <p className="text-[11px] text-muted-foreground">Default comes from VITE_WAYFINDER_API_URL. Changes are saved in this browser.</p>
      </PopoverContent>
    </Popover>
  );
}

function ErrorBanner({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const title = error.status === 422 ? "We couldn't plan that journey" : error.status === 400 ? "Check your request" : error.status === 0 ? "Connection problem" : "Something went wrong";
  return (
    <div role="alert" className="mt-3 flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        <p className="text-sm text-muted-foreground">{error.message}</p>
        {error.preferences && <p className="mt-1 text-xs text-muted-foreground">We've prefilled what we understood in the preferences panel — correct it and apply.</p>}
      </div>
      <button onClick={onRetry} className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-secondary">Retry</button>
    </div>
  );
}

const STEPS = ["Understand request", "Find places", "Generate routes", "Gather street, crime & weather data", "Score routes", "Explain recommendation"];
function PlanningOverlay() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, STEPS.length - 1)), 6000); return () => clearInterval(t); }, []);
  return (
    <div className="absolute inset-0 z-[500] grid place-items-center bg-background/70 backdrop-blur-sm">
      <div className="w-72 rounded-2xl border border-border bg-card p-5">
        <div className="mb-3 flex items-center gap-2 font-medium"><Loader2 className="size-4 animate-spin text-primary" />Planning your journey…</div>
        <ol className="space-y-1.5 text-sm">
          {STEPS.map((s, j) => (
            <li key={s} className={cn("flex items-center gap-2", j > i ? "text-muted-foreground/50" : j === i ? "text-foreground" : "text-muted-foreground")}>
              {j < i ? <CheckCircle2 className="size-3.5 text-success" /> : j === i ? <Loader2 className="size-3.5 animate-spin" /> : <CircleDashed className="size-3.5" />}{s}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">Live requests can take up to a minute.</p>
      </div>
    </div>
  );
}

function MapLegend({ plan }: { plan: PlanResponse }) {
  return (
    <div className="absolute bottom-3 left-3 z-[400] rounded-lg border border-border bg-card/90 px-3 py-2 text-[11px] backdrop-blur">
      <div className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-destructive" />Reported crimes{plan.context.crimeMonth ? ` (${plan.context.crimeMonth})` : ""}</div>
      <div className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-warning" />Unlit sections (selected route)</div>
    </div>
  );
}

function ScoreBar({ label, value, missing, worst }: { label: string; value: number | null | undefined; missing?: string | undefined; worst?: boolean }) {
  if (value === undefined) return null;
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)_34px] items-center gap-2 text-xs" title={missing}>
      <span className="truncate text-muted-foreground">{label}</span>
      {value === null ? (
        <span className="truncate rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">No data{worst ? " · ranked on worst case" : ""}</span>
      ) : (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} /></div>
      )}
      <span className="text-right font-mono">{value ?? "—"}</span>
    </div>
  );
}

function RouteCard({ route, plan, color, selected, onClick }: { route: Route; plan: PlanResponse; color: string; selected: boolean; onClick: () => void }) {
  const ex = plan.explanation.routes.find((r) => r.id === route.id);
  const rec = plan.explanation.recommendedRouteId === route.id;
  const Icon = MODE_ICON[route.mode] ?? RouteIcon;
  return (
    <button onClick={onClick} className={cn("rounded-2xl border bg-card p-4 text-left transition", selected ? "border-primary" : "border-border hover:border-muted-foreground/40")} style={selected ? { boxShadow: "var(--shadow-glow)" } : undefined}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />#{route.rank}
            {rec && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Recommended</span>}
          </div>
          <div className="mt-1 truncate font-display text-lg font-semibold">{ex?.label ?? `Route ${route.rank}`}</div>
        </div>
        <div className="text-right"><div className="font-display text-3xl font-bold" style={{ color }}>{route.overall}</div><div className="text-[10px] text-muted-foreground">/ 100</div></div>
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        <span className="inline-flex items-center gap-1"><Clock className="size-3.5 text-muted-foreground" />{fmtDuration(route.duration)}</span>
        <span className="inline-flex items-center gap-1"><Icon className="size-3.5 text-muted-foreground" />{fmtDistance(route.distance)}</span>
        {route.metrics?.transit && <span className="text-muted-foreground">{route.metrics.transit.changes} changes</span>}
      </div>
      {route.legs && route.legs.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
          {route.legs.map((l, i) => <span key={i} className={cn("rounded px-1.5 py-0.5", l.isDisrupted ? "bg-destructive/20 text-destructive" : "bg-secondary")}>{l.line ?? l.mode}</span>)}
        </div>
      )}
      {ex?.verdict && <p className="mt-2 text-sm text-muted-foreground">{ex.verdict}</p>}
      <div className="mt-3 space-y-1.5">
        {(Object.keys(route.scores) as Dimension[]).map((d) => (
          <ScoreBar key={d} label={DIMENSION_LABELS[d] ?? d} value={route.scores[d]} missing={route.missing?.[d]} worst={route.rankedOnWorstCase?.includes(d) ?? false} />
        ))}
      </div>
      {route.flags && route.flags.length > 0 && (
        <ul className="mt-3 space-y-1">
          {route.flags.map((f, i) => <li key={i} className={cn("flex gap-1.5 text-xs", f.type === "data" ? "text-muted-foreground" : "text-warning")}><AlertTriangle className="mt-0.5 size-3 shrink-0" />{f.text}</li>)}
        </ul>
      )}
      <div className="mt-3 text-[10px] uppercase tracking-wider text-muted-foreground">Routing: {route.source}</div>
    </button>
  );
}

function ExplanationPanel({ plan, selected, colorOf }: { plan: PlanResponse; selected: string | null; colorOf: (id: string) => string }) {
  const e = plan.explanation;
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wider text-primary"><Sparkles className="size-3.5" />Why we recommend this · {plan.ai.explanation === "claude" ? "AI explanation" : "Rules-based explanation"}</div>
      <h2 className="font-display text-2xl font-semibold">{e.headline}</h2>
      <p className="mt-2 text-muted-foreground">{e.summary}</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {e.routes.map((r) => (
          <div key={r.id} className={cn("rounded-xl border p-3", r.id === selected ? "border-primary/60" : "border-border")}>
            <div className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: colorOf(r.id) }} />{r.label}</div>
            <ul className="mt-2 space-y-1 text-sm">
              {r.pros.map((p) => <li key={p} className="flex gap-1.5"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />{p}</li>)}
              {r.cons.map((c) => <li key={c} className="flex gap-1.5 text-muted-foreground"><XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />{c}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {e.tradeoffs && <div className="mt-4 rounded-xl bg-secondary/60 p-3 text-sm"><b>Trade-offs: </b>{e.tradeoffs}</div>}
      {e.caveats.length > 0 && <ul className="mt-3 space-y-1 text-xs text-muted-foreground">{e.caveats.map((c) => <li key={c}>• {c}</li>)}</ul>}
    </section>
  );
}

function ContextPanel({ plan }: { plan: PlanResponse }) {
  const c = plan.context;
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-sm"><span className="truncate font-medium">{plan.origin.name}</span><ArrowRight className="size-4 shrink-0 text-muted-foreground" /><span className="truncate font-medium">{plan.destination.name}</span></div>
      <p className="mt-1 text-xs text-muted-foreground">{plan.preferences.summary}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-secondary/60 p-2">{c.isDark ? <Moon className="mb-1 size-4 text-accent" /> : <Sun className="mb-1 size-4 text-accent" />}{c.londonTime}<div className="text-muted-foreground">{c.isDark ? "Dark outside" : "Daylight"}</div></div>
        <div className="rounded-lg bg-secondary/60 p-2">
          {c.weather ? <><div className="font-mono text-base">{Math.round(c.weather.temperature)}°C</div><div className="text-muted-foreground">{c.weather.description}</div></> : <><div>Weather</div><div className="text-muted-foreground">{c.weatherUnavailable ?? "Unavailable"}</div></>}
        </div>
      </div>
      {c.adjustments.length > 0 && <ul className="mt-3 space-y-1 text-xs">{c.adjustments.map((a) => <li key={a} className="flex gap-1.5"><Sparkles className="mt-0.5 size-3 shrink-0 text-primary" />{a}</li>)}</ul>}
      {c.disruptions && c.disruptions.length > 0 && (
        <div className="mt-3 space-y-1">{c.disruptions.map((d) => <div key={d.id} className="rounded-lg border border-warning/30 bg-warning/10 p-2 text-xs"><b>{d.name}</b>: {d.severity}</div>)}</div>
      )}
      {c.unscoredPriorities.length > 0 && (
        <div className="mt-3 text-xs text-muted-foreground">Couldn't score: {c.unscoredPriorities.map((u) => `${u.label} (${u.reason})`).join("; ")}</div>
      )}
    </section>
  );
}

// `scored`: dimensions the backend actually scored for the planned mode. A priority of 0 is
// the user's choice, not "n/a", so applicability comes from the scores, not the weights.
function PreferencePanel({ draft, setDraft, onApply, onReset, busy, scored }: { draft: Preferences; setDraft: (p: Preferences) => void; onApply: () => void; onReset: () => void; busy: boolean; scored?: Set<Dimension> | undefined }) {
  const set = (patch: Partial<Preferences>) => setDraft({ ...draft, ...patch });
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-display font-semibold">Adjust preferences</h3>
        <button onClick={onReset} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><RotateCcw className="size-3" />Reset</button></div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="space-y-1"><span className="text-muted-foreground">From</span><Input value={draft.origin ?? ""} onChange={(e) => set({ origin: e.target.value || null })} placeholder="Your location" /></label>
        <label className="space-y-1"><span className="text-muted-foreground">To</span><Input value={draft.destination} onChange={(e) => set({ destination: e.target.value })} /></label>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-secondary/60 p-1">
        {(Object.keys(MODE_ICON) as Mode[]).map((m) => { const I = MODE_ICON[m]; return (
          <button key={m} onClick={() => set({ mode: m })} aria-pressed={draft.mode === m} className={cn("flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] capitalize", draft.mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}><I className="size-4" />{m}</button>
        ); })}
      </div>
      <label className="mt-3 block text-xs"><span className="text-muted-foreground">Time of day</span>
        <select value={draft.timeOfDay} onChange={(e) => set({ timeOfDay: e.target.value as Preferences["timeOfDay"] })} className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5">
          {["now", "morning", "daytime", "evening", "night"].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <div className="mt-4 space-y-3">
        {(Object.keys(draft.priorities) as Dimension[]).map((d) => (
          <div key={d}>
            <div className="mb-1 flex justify-between text-xs"><span>{DIMENSION_LABELS[d] ?? d}</span>
              <span className="font-mono text-muted-foreground">{draft.priorities[d]}/5{scored && !scored.has(d) ? " · n/a for mode" : ""}</span></div>
            <Slider min={0} max={5} step={1} value={[draft.priorities[d] ?? 0]} onValueChange={([v]) => set({ priorities: { ...draft.priorities, [d]: v ?? 0 } })} aria-label={DIMENSION_LABELS[d]} />
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between text-xs">
        <span>Step-free only</span><Switch checked={draft.constraints.stepFree} onCheckedChange={(v) => set({ constraints: { ...draft.constraints, stepFree: v } })} />
      </div>
      <label className="mt-2 flex items-center justify-between gap-2 text-xs"><span>Max duration (min)</span>
        <Input type="number" min={1} className="w-24" value={draft.constraints.maxDurationMinutes ?? ""} onChange={(e) => set({ constraints: { ...draft.constraints, maxDurationMinutes: e.target.value ? Number(e.target.value) : null } })} placeholder="Any" />
      </label>
      <button onClick={onApply} disabled={busy || !draft.destination} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 font-medium text-primary-foreground disabled:opacity-50">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}Re-rank routes
      </button>
    </section>
  );
}

function DataPanel({ plan }: { plan: PlanResponse }) {
  const icon = { ok: <CheckCircle2 className="size-3.5 text-success" />, partial: <AlertTriangle className="size-3.5 text-warning" />, unavailable: <XCircle className="size-3.5 text-destructive" /> };
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between"><h3 className="flex items-center gap-2 font-display font-semibold"><Database className="size-4" />Data sources</h3>
        {plan.demo && <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-accent">Demo data</span>}</div>
      <ul className="space-y-2 text-xs">
        {plan.dataSources.map((d) => (
          <li key={d.name} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">{icon[d.status]}<div className="min-w-0"><div className="font-medium">{d.name} <span className="text-muted-foreground">· {d.status}</span></div><div className="text-muted-foreground">{d.detail}</div></div></li>
        ))}
      </ul>
      <div className="mt-3 border-t border-border pt-3 text-[11px] text-muted-foreground space-y-0.5">
        <div>Computed at {plan.context.londonTime} (London){plan.context.crimeMonth ? ` · crime data for ${plan.context.crimeMonth}` : ""}</div>
        {plan.context.weather && <div>Weather: {plan.context.weather.source} · sunrise {plan.context.weather.sunrise}, sunset {plan.context.weather.sunset}</div>}
        <div>Understanding: {plan.ai.extraction} · Explanation: {plan.ai.explanation}</div>
        {plan.ai.errors.length > 0 && <div className="text-warning">AI fallback used: {plan.ai.errors.join("; ")}</div>}
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted-foreground">Pipeline trace ({plan.trace.reduce((a, t) => a + t.ms, 0)} ms)</summary>
        <ol className="mt-2 space-y-1">{plan.trace.map((t) => <li key={t.step} className="flex justify-between gap-2"><span className={t.status === "error" ? "text-destructive" : ""}>{t.step}{t.detail ? ` — ${t.detail}` : ""}</span><span className="font-mono text-muted-foreground">{t.ms}ms</span></li>)}</ol>
      </details>
    </section>
  );
}
