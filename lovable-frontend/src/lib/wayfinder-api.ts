// Typed client for the Wayfinder backend (contract: API.md). No scoring or routing logic lives here.

export type Mode = "walking" | "cycling" | "driving" | "transit";
export type TimeOfDay = "now" | "morning" | "daytime" | "evening" | "night";
export type Dimension =
  | "speed" | "safety" | "lighting" | "busyStreets" | "cycleInfrastructure"
  | "quietRoads" | "accessibility" | "reliability" | "simplicity";

export interface Preferences {
  origin: string | null;
  destination: string;
  mode: Mode;
  timeOfDay: TimeOfDay;
  priorities: Partial<Record<Dimension, number>>;
  constraints: { stepFree: boolean; maxDurationMinutes: number | null };
  summary: string;
  weights?: Partial<Record<Dimension, number>>;
}

export interface Place { name: string; label?: string; lat: number; lng: number; source: string }
export interface Disruption { id: string; name: string; mode: string; severity: string; description: string }
export interface Flag { type: "warning" | "constraint" | "disruption" | "data"; text: string }
export interface Leg {
  mode: string; line: string | null; lineIds: string[]; summary: string; duration: number;
  coords: [number, number][]; isDisrupted: boolean; disruptions: string[];
}
type Unavailable = { available: false; reason: string };
export interface RouteMetrics {
  distance: number; duration: number; streetDistance: number;
  crime: { available: true; complete: boolean; coverage: number; total: number; personalSafety: number; personalSafetyPerKm: number; byCategory: Record<string, number>; hotspotStreets: { street: string; count: number }[] } | Unavailable;
  lighting: { available: true; litFraction: number; unlitFraction: number; unknownFraction: number; knownFraction: number; unlitPoints: [number, number][] } | Unavailable;
  streets: { available: true; coverage: number; mainRoadFraction: number; activeStreetFraction: number; isolatedPathFraction: number; cycleInfraFraction: number; busyRoadNoCycleInfraFraction: number; steps: number; mainStreets: string[] } | Unavailable;
  amenities: { available: true; count: number; perKm: number; lateNight: number } | Unavailable;
  transit: null | { changes: number; walkingMinutes: number; lines: string[]; statusAvailable: boolean; disruptedLines: Disruption[]; legDisruptions: { line: string; details: string[] }[]; stairs: number; stepFreeRequested: boolean };
}
export interface Route {
  id: string; rank: number; overall: number; mode: Mode; source: string;
  coords: [number, number][]; distance: number; duration: number;
  scores: Partial<Record<Dimension, number | null>>;
  missing?: Partial<Record<Dimension, string>>;
  rankedOnWorstCase?: Dimension[];
  flags?: Flag[]; legs?: Leg[]; metrics?: RouteMetrics;
}
export interface Explanation {
  recommendedRouteId: string; headline: string; summary: string;
  routes: { id: string; label: string; verdict: string; pros: string[]; cons: string[] }[];
  tradeoffs: string; caveats: string[];
}
export interface DataSource { name: string; status: "ok" | "partial" | "unavailable"; detail: string }
export interface TraceStep { step: string; ms: number; status: "ok" | "error"; detail?: string }
export interface PlanResponse {
  query: string; demo: boolean; preferences: Preferences; origin: Place; destination: Place;
  context: {
    londonTime: string; isDark: boolean;
    weather: { temperature: number; precipitation: number; windSpeed: number; description: string; isDay: boolean; sunrise: string; sunset: string; source: string } | null;
    weatherUnavailable: string | null; crimeMonth: string | null; disruptions: Disruption[] | null;
    adjustments: string[]; unscoredPriorities: { dimension: Dimension; label: string; reason: string }[]; dataSources: string[];
  };
  routes: Route[];
  crimes: { id: number; category: string; lng: number; lat: number; street: string }[];
  explanation: Explanation;
  ai: { extraction: "claude" | "rules" | "user"; explanation: "claude" | "rules"; errors: string[] };
  dataSources: DataSource[];
  trace: TraceStep[];
}
export interface Health { ok: boolean; demo: boolean; ai: boolean; model: string | null; ors: boolean }
export interface PlanRequest { query?: string; userLocation?: { lat: number; lng: number }; preferences?: Preferences }

export class ApiError extends Error {
  constructor(message: string, public status: number, public preferences?: Preferences) { super(message); }
}

export const DEFAULT_API_BASE = (import.meta.env["VITE_WAYFINDER_API_URL"] as string | undefined) ?? "http://localhost:8787";

function url(base: string, path: string) { return `${base.replace(/\/$/, "")}${path}`; }

async function request<T>(base: string, path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url(base, path), { ...init, signal: ctrl.signal, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    if (ctrl.signal.aborted) throw new ApiError("The request timed out. Live planning can take up to a minute — try again.", 0);
    throw new ApiError("Can't reach the Wayfinder backend. Check the server address in Connection settings (and that CORS or a proxy is set up).", 0);
  } finally { clearTimeout(t); }
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; preferences?: Preferences };
    throw new ApiError(b.error ?? `Server error (${res.status})`, res.status, b.preferences);
  }
  if (body === null) throw new ApiError("The backend returned an unexpected response (not JSON). Is the server address correct?", res.status);
  return body as T;
}

export const getHealth = (base: string) => request<Health>(base, "/api/health", { method: "GET" }, 8000);
export const planJourney = (base: string, req: PlanRequest) =>
  request<PlanResponse>(base, "/api/plan", { method: "POST", body: JSON.stringify(req) }, 95_000);

export const DIMENSION_LABELS: Record<Dimension, string> = {
  speed: "Speed", safety: "Safety", lighting: "Lighting", busyStreets: "Busy streets",
  cycleInfrastructure: "Cycle lanes", quietRoads: "Quiet roads", accessibility: "Accessibility",
  reliability: "Reliability", simplicity: "Simplicity",
};
export const fmtDuration = (s: number) => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
