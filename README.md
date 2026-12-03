# Wayfinder

**Wayfinder** is an intelligent navigation platform designed to help people make better journey decisions by considering more than just distance and travel time.

Initially focused on **London**, Wayfinder aims to incorporate safety, convenience, accessibility and real-world travel conditions into personalised route recommendations.

---

## The Problem

Conventional navigation applications primarily optimise journeys around travel time and distance.

However, the fastest route isn't necessarily the most suitable:

- Someone **walking home at night** might prioritise well-lit, busy streets.
- A **cyclist** might prefer dedicated cycle lanes over faster but more hazardous roads.
- A **commuter** might prioritise avoiding transport disruptions.

Wayfinder aims to account for these individual priorities.

## How It Works

1. **Natural-language input** – Users describe their destination, transport mode and route preferences.
2. **Preference extraction** – An LLM converts the request into structured preferences and constraints.
3. **Data retrieval** – The backend retrieves relevant information from external APIs and datasets.
4. **Route generation** – A routing engine generates alternative journeys.
5. **Route evaluation** – Deterministic processing evaluates routes against relevant metrics.
6. **AI analysis** – An LLM interprets the evidence, explains trade-offs and provides personalised recommendations.

```
User request ──► LLM (preference extraction) ──► Data retrieval ──► Routing engine
                                                                        │
     Recommendation ◄── LLM (analysis & explanation) ◄── Route evaluation
```

## Key Features

- Personalised route recommendations
- Safety-aware route evaluation
- Historical crime data integration
- Street lighting and infrastructure considerations
- Nearby businesses and amenities
- Public transport disruptions
- Natural-language route preferences
- Explainable route comparisons

## Data Sources

| Source | Intended use |
| --- | --- |
| [Police.uk](https://data.police.uk/) | Historical crime statistics |
| [OpenStreetMap](https://www.openstreetmap.org/) | Street networks, amenities and infrastructure |
| [TfL Unified API](https://api.tfl.gov.uk/) | Public transport information and disruptions |
| [openrouteservice](https://openrouteservice.org/) / [OSRM](https://project-osrm.org/) | Route generation |
| London local authority datasets | Street lighting and other infrastructure |
| Weather APIs | Weather conditions |

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React / Vite |
| Styling | Tailwind CSS |
| Mapping | Leaflet / OpenStreetMap |
| Backend | Node.js |
| AI | Claude API |
| Routing | OpenStreetMap-based routing services |

> Technology choices and integrations are subject to change during development.

## Getting Started

Requires Node.js 20.12+ (22+ recommended). The frontend's dependencies are installed with
[bun](https://bun.sh) via `npx`; there's nothing extra to install (npm can't install the Lovable project because of an npm bug with its `overrides`).

```bash
npm install            # backend + Lovable frontend (lovable-frontend/)
cp .env.example .env   # optional: add ANTHROPIC_API_KEY
npm run dev            # live data:  backend http://localhost:8787 + frontend http://localhost:5173
npm run dev:demo       # demo data:  same, but synthetic data, no network or keys needed
```

Open http://localhost:5173. The badge at the top right shows **Live data**, **Demo mode** or **Backend offline**.

**No install at all:** open [`standalone/wayfinder-demo.html`](standalone/wayfinder-demo.html) in a browser. It's one self-contained file with the Lovable UI and the backend's demo pipeline running in the page. It works offline on synthetic demo data; map tiles need internet. Rebuild it with `npm run build:standalone`.

The Lovable app in `lovable-frontend/` is the primary UI. The original React client in `client/` still works as a fallback (`npm run dev:classic`, or `npm run build && npm start` to serve it from the backend on :8787).

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev:demo` | Run with synthetic data only. No external API calls, works offline. |
| `npm run dev:watch` | Like `dev`, but restarts the backend when its code changes |
| `npm run dev:classic` | Backend + the original `client/` UI |
| `npm test` | Backend unit and end-to-end (demo-mode) tests, plus the frontend tests |
| `npm run check:live` | Calls every external API (and Claude, if a key is set) through the real provider code and reports what works |
| `npm run build && npm start` | Production build; the API also serves the web app on :8787 |

Without `ANTHROPIC_API_KEY`, steps 2 and 6 use a keyword parser and a template summary instead of Claude, so the app still works end to end.

Behind a proxy, set `NODE_USE_ENV_PROXY=1`: Node's built-in `fetch` ignores `HTTPS_PROXY` otherwise.

### Missing data

When a source fails or its coverage is too thin, the affected scores are **`null` ("no data")**, not 0 and not 100. They are left out of the overall score, flagged on the route, and listed as caveats in the explanation. For example:
- crime data missing for any part of a route → no safety score for that route
- lighting known for less than half of a route → no lighting score; unknown stretches never count as lit
- TfL line status unavailable → no reliability score, unless a disruption is already known

Darkness is worked out from the sun's position, so it doesn't depend on the weather API.

## Architecture

```
client/                 React + Vite + Tailwind + Leaflet
  src/App.jsx           layout, state, map overlays
  src/components/       search, preferences (sliders), recommendation, route cards, pipeline trace, map
server/
  src/pipeline.js       orchestrates the 6 steps and returns a full trace
  src/providers/        geocode (Nominatim + offline gazetteer), routing (OSRM / openrouteservice),
                        tfl (Journey Planner + line status), police (street crime), osm (Overpass), weather (Open-Meteo),
                        mock (deterministic demo data)
  src/evaluate/         metrics.js: measures each route; score.js: weights metrics by your priorities
  src/ai/               claude.js (structured outputs), fallback.js (rule-based), schemas.js
```

**API:** `POST /api/plan` with `{ "query": "walk from UCL to Angel at night", "userLocation"?: {lat,lng}, "preferences"?: {...} }`.
Passing `preferences` skips extraction, which is how the "Adjust" sliders re-rank routes.

### How routes are evaluated

Each route is sampled every 20 m and matched to OpenStreetMap ways (within 20 m):

| Metric | Source | Used for |
| --- | --- | --- |
| Personal-safety crimes within 50 m, per km (violence, robbery, theft from the person, public order, weapons, ASB) | Police.uk, latest month | Safety score (relative to the best alternative, blended with an absolute scale) |
| % of route on `lit=yes` / `lit=no` / unknown streets | OSM `lit` tag | Lighting score |
| Shops and venues within 50 m, % on active streets vs footpaths and alleys | OSM | Busy-streets score |
| % on cycle lanes and tracks, % on main roads without them | OSM `cycleway*`, `highway` | Cycle-infrastructure and quiet-roads scores |
| Number of `highway=steps` | OSM | Step-free score and constraint |
| Disrupted lines used, changes, walking time | TfL | Reliability and simplicity scores |

The overall score is a weighted average, using the priorities taken from the request (0–5). It is adjusted for conditions: after dark, lighting and safety get extra weight.

## Project Status

🚧 **Early-stage development / MVP.**

Initially targeting London, with potential expansion across England.

## Disclaimer

Wayfinder is intended to provide additional information to support journey decisions, **not to guarantee personal safety**.

Crime statistics are historical indicators, not predictions of individual risk. Data availability, accuracy and coverage may vary geographically.

## Roadmap

- [ ] Cycling and pedestrian accessibility optimisation
- [ ] Dynamic route recommendations
- [ ] Time-dependent safety and convenience indicators
- [ ] Expanded geographical coverage
- [ ] Additional real-time transport and environmental data
