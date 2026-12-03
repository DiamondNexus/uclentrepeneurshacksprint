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
