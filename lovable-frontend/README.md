# Wayfinder Journey Guide

Build a polished, modern frontend for Wayfinder, an intelligent navigation application.
The backend already exists and handles:
Natural-language preference extraction
Route generation
External data retrieval
Deterministic route scoring
Recommendation explanations
Your job is exclusively to build the frontend.
Design requirements:
A prominent natural-language journey search.
An interactive map displaying alternative routes.
Route comparison cards showing estimated time, distance, scores and trade-offs.
A preference adjustment panel with sliders.
A detailed explanation panel showing why routes were recommended.
Clear indicators of data sources and data freshness.
Responsive desktop and mobile layouts.
Integration requirements:
Use the actual backend API contract I provide.
Do not invent endpoints or response formats.
Do not recreate backend scoring or routing logic.
Do not replace real functionality with mock data.
Include loading, error and unavailable-data states.
Keep the interface usable in demo mode.
Prioritise a visually impressive, functional demonstration over unnecessary features.
Do not spend time implementing authentication, accounts, databases or unrelated functionality.

Backend API contract (API.md from the GitHub repo DiamondNexus/uclentrepeneurshacksprint):

# Wayfinder backend API

Base URL: `http://localhost:8787` (set with `PORT`). All bodies are JSON.
In development the Vite frontend (`:5173`) proxies `/api/*` to the backend, so the frontend calls relative paths (`/api/plan`). In production, `npm start` serves the built frontend and the API from the same origin (`:8787`).

CORS is **not** enabled. A frontend hosted on another origin (e.g. Lovable) must either proxy `/api` to the backend or the backend needs `cors` added.

---

## `GET /api/health`

Backend status and configuration.

```json
{ "ok": true, "demo": false, "ai": false, "model": null, "ors": false }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ok` | boolean | Always `true` if the server is up |
| `demo` | boolean | `true` when `WAYFINDER_DEMO=1` (synthetic data, no external calls) |
| `ai` | boolean | `true` when an Anthropic key is configured (Claude used for steps 2 and 6) |
| `model` | string \| null | Claude model id when `ai` is true, e.g. `"claude-opus-5-5"` |
| `ors` | boolean | `true` when an openrouteservice key is configured |

## `GET /api/places`

The offline gazetteer of London places (used for demo mode and as a geocoding fallback).

```json
[{ "name": "King's Cross", "lng": -0.124, "lat": 51.5308 }, ...]
```

## `POST /api/plan`

Runs the whole pipeline and returns ranked, explained routes. **Live requests take about 15–60 s** (most of it is OpenStreetMap/Overpass), so show a loading state and use a timeout of at least 90 s. Demo mode answers in under 100 ms.

### Request

```json
{
  "query": "Walking home from UCL to Angel late at night alone, I want well-lit, busy streets",
  "userLocation": { "lat": 51.5246, "lng": -0.134 },
  "preferences": { ... }
}
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `query` | string (≤ 1000 chars) | yes, unless `preferences` is given | Natural-language request |
| `userLocation` | `{ lat: number, lng: number }` | no | Used as the start when the query names no origin |
| `preferences` | Preferences object (below) | no | Skips extraction and uses these. This is how "Adjust" re-ranks: send back `response.preferences` with changes |

### Success response (200)

```jsonc
{
  "query": "string",
  "demo": false,
  "preferences": {
    "origin": "UCL" | null,
    "destination": "Angel",
    "mode": "walking" | "cycling" | "driving" | "transit",
    "timeOfDay": "now" | "morning" | "daytime" | "evening" | "night",
    "priorities": {            // 0–5 each, as understood from the request
      "speed": 3, "safety": 4, "lighting": 5, "busyStreets": 4, "cycleInfrastructure": 2,
      "quietRoads": 1, "accessibility": 1, "reliability": 3, "simplicity": 2
    },
    "constraints": { "stepFree": false, "maxDurationMinutes": null },
    "summary": "string",
    "weights": { /* same keys as priorities: effective weights after context
                    adjustments; 0 for dimensions irrelevant to the mode */ }
  },
  "origin":      { "name": "string", "label": "string?", "lat": 0, "lng": 0, "source": "nominatim" | "gazetteer" | "coordinates" | "device" },
  "destination": { "name": "string", "label": "string?", "lat": 0, "lng": 0, "source": "..." },
  "context": {
    "londonTime": "string",
    "isDark": true,                     // from the sun's position (no API needed)
    "weather": { "temperature": 10.6, "precipitation": 0.1, "windSpeed": 12, "description": "light drizzle",
                 "isDay": false, "sunrise": "07:52", "sunset": "15:53", "source": "open-meteo" } | null,
    "weatherUnavailable": "reason" | null,
    "crimeMonth": "2026-09" | null,
    "disruptions": [ { "id": "central", "name": "Central", "mode": "tube", "severity": "Minor Delays", "description": "string" } ] | null,
    "adjustments": [ "It is dark, so lighting and safety get extra weight." ],
    "unscoredPriorities": [ { "dimension": "lighting", "label": "Street lighting", "reason": "string" } ],
    "dataSources": [ "Police.uk crime data: ok", "..." ]
  },
  "routes": [ Route, ... ],             // 2–4 routes, unsorted; use `rank`
  "crimes": [ { "id": 137527059, "category": "anti-social-behaviour", "lng": -0.12, "lat": 51.53, "street": "On or near Omega Place" } ],
  "explanation": {
    "recommendedRouteId": "r2",
    "headline": "string",
    "summary": "string",
    "routes": [ { "id": "r1", "label": "Via Euston Road", "verdict": "string", "pros": ["string"], "cons": ["string"] } ],
    "tradeoffs": "string",
    "caveats": [ "string" ]
  },
  "ai": { "extraction": "claude" | "rules" | "user", "explanation": "claude" | "rules", "errors": [ "string" ] },
  "dataSources": [ { "name": "Police.uk crime data", "status": "ok" | "partial" | "unavailable", "detail": "string" } ],
  "trace": [ { "step": "Understand request", "ms": 5, "status": "ok" | "error", "detail": "string?" } ]   // 6 steps
}
```

**Route**

```jsonc
{
  "id": "r1",
  "rank": 1,                       // 1 = best match
  "overall": 84,                   // 0–100
  "mode": "walking",
  "source": "osrm" | "openrouteservice" | "tfl" | "demo",
  "coords": [[lng, lat], ...],     // GeoJSON order! Leaflet needs [lat, lng]
  "distance": 2555,                // metres
  "duration": 2040,                // seconds
  "scores": {                      // 0–100, or null = "no data" (show as such, never as 0)
    "speed": 100, "safety": 60, "lighting": 100, "busyStreets": 94, "quietRoads": 12, "accessibility": 100
    // cycling adds "cycleInfrastructure"; transit adds "reliability", "simplicity"
  },
  "missing": { "lighting": "OpenStreetMap data unavailable" },   // reason for each null score
  "rankedOnWorstCase": ["lighting"],   // null dimensions ranked on the worst alternative
  "flags": [ { "type": "warning" | "constraint" | "disruption" | "data", "text": "string" } ],
  "legs": [                        // transit only
    { "mode": "walking" | "tube" | "bus" | "elizabeth-line" | "...", "line": "Elizabeth line" | null, "lineIds": ["elizabeth"],
      "summary": "string", "duration": 360, "coords": [[lng, lat]], "isDisrupted": false, "disruptions": ["string"] }
  ],
  "metrics": {
    "distance": 2555, "duration": 2040, "streetDistance": 2555,
    "crime": { "available": true, "complete": true, "coverage": 1, "total": 180, "personalSafety": 111,
               "personalSafetyPerKm": 45.4, "byCategory": { "violent-crime": 40 }, "hotspotStreets": [ { "street": "string", "count": 9 } ] }
             | { "available": false, "reason": "Crime data unavailable" },
    "lighting": { "available": true, "litFraction": 0.95, "unlitFraction": 0, "unknownFraction": 0.05, "knownFraction": 0.95,
                  "unlitPoints": [[lng, lat]] } | { "available": false, "reason": "string" },
    "streets": { "available": true, "coverage": 1, "mainRoadFraction": 0.88, "activeStreetFraction": 0.9, "isolatedPathFraction": 0,
                 "cycleInfraFraction": 0.65, "busyRoadNoCycleInfraFraction": 0.2, "steps": 0, "mainStreets": ["Euston Road"] }
               | { "available": false, "reason": "string" },
    "amenities": { "available": true, "count": 117, "perKm": 48, "lateNight": 36 } | { "available": false, "reason": "string" },
    "transit": null | { "changes": 0, "walkingMinutes": 14, "lines": ["elizabeth"], "statusAvailable": true,
                        "disruptedLines": [ /* same shape as context.disruptions */ ], "legDisruptions": [ { "line": "D7", "details": ["string"] } ],
                        "stairs": 0, "stepFreeRequested": false }
  }
}
```

### Errors

`{ "error": "human-readable message", "preferences": { ... } | undefined }`

| Status | When |
| --- | --- |
| 400 | No `query` and no `preferences`; query over 1000 characters |
| 422 | Couldn't understand the destination; no origin and no `userLocation`; place not found; place outside Greater London; no route found |
| 500 | Unexpected server error |

For 422s about understanding, `preferences` carries what was extracted so the UI can prefill a correction.

An unavailable external API **never** makes `/api/plan` fail (routing excepted: without routes there is nothing to rank). The data source is reported in `dataSources` with `status: "unavailable"` or `"partial"`, and the affected scores come back as `null`.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/cdf7bbfb-11f6-4467-bdce-2a1941feef20).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
