// JSON schemas for Claude structured outputs (output_config.format).
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const priority = (description) => ({ type: 'integer', description: `${description} 0 = don't care, 5 = top priority.` });

export const PREFERENCES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['origin', 'destination', 'mode', 'timeOfDay', 'priorities', 'constraints', 'summary'],
  properties: {
    origin: nullable({ type: 'string', description: 'Start place as written by the user, or null if not given / "my location".' }),
    destination: nullable({ type: 'string', description: 'Destination place as written by the user, or null if not given.' }),
    mode: { type: 'string', enum: ['walking', 'cycling', 'driving', 'transit'] },
    timeOfDay: { type: 'string', enum: ['now', 'morning', 'daytime', 'evening', 'night'] },
    priorities: {
      type: 'object',
      additionalProperties: false,
      required: ['speed', 'safety', 'lighting', 'busyStreets', 'cycleInfrastructure', 'quietRoads', 'accessibility', 'reliability', 'simplicity'],
      properties: {
        speed: priority('Getting there quickly.'),
        safety: priority('Avoiding areas with higher recorded street crime.'),
        lighting: priority('Well-lit streets.'),
        busyStreets: priority('Busy, active streets with shops and people (vs quiet back streets or paths).'),
        cycleInfrastructure: priority('Cycle lanes / tracks (cycling only).'),
        quietRoads: priority('Avoiding main roads and heavy traffic.'),
        accessibility: priority('Avoiding steps; step-free access.'),
        reliability: priority('Avoiding disrupted public transport lines.'),
        simplicity: priority('Fewer changes and less walking on public transport.'),
      },
    },
    constraints: {
      type: 'object',
      additionalProperties: false,
      required: ['stepFree', 'maxDurationMinutes'],
      properties: {
        stepFree: { type: 'boolean', description: 'True only if the user needs step-free access (wheelchair, pram, mobility aid, heavy luggage).' },
        maxDurationMinutes: nullable({ type: 'integer' }),
      },
    },
    summary: { type: 'string', description: 'One short sentence restating what the user wants, in second person.' },
  },
};

export const EXPLANATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['recommendedRouteId', 'headline', 'summary', 'routes', 'tradeoffs', 'caveats'],
  properties: {
    recommendedRouteId: { type: 'string' },
    headline: { type: 'string', description: 'Max ~12 words.' },
    summary: { type: 'string', description: '2-3 sentences explaining the recommendation, citing the evidence.' },
    routes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'label', 'verdict', 'pros', 'cons'],
        properties: {
          id: { type: 'string' },
          label: { type: 'string', description: 'Short memorable name, e.g. "Via Euston Road" or "Quickest".' },
          verdict: { type: 'string', description: 'One sentence.' },
          pros: { type: 'array', items: { type: 'string' } },
          cons: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    tradeoffs: { type: 'string', description: 'One or two sentences on the main trade-off between the options.' },
    caveats: { type: 'array', items: { type: 'string' }, description: 'Data limitations relevant to this answer.' },
  },
};
