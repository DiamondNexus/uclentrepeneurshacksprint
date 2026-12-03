import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { EXPLANATION_SCHEMA, PREFERENCES_SCHEMA } from './schemas.js';

let client;
const getClient = () => (client ??= new Anthropic());
/** Tests only: inject a client (e.g. one with a stubbed fetch). */
export const setClientForTesting = (c) => (client = c);

const EXTRACT_SYSTEM = `You are the preference-extraction step of Wayfinder, a London navigation app that ranks routes by more than travel time: street crime, lighting, busy streets, cycle infrastructure, step-free access and public transport disruptions.

Convert the user's request into the structured preferences schema.
- Copy place names as the user wrote them; do not invent places. Use null for origin when the user gives none or says "here"/"my location".
- Infer the transport mode from context ("walk", "on foot" -> walking; "bike", "cycle" -> cycling; "tube", "bus", "public transport", "commute by train" -> transit; "drive" -> driving). Default to walking.
- Set priorities from what the user says and clearly implies. Someone walking home alone at night implicitly cares about safety, lighting and busy streets. A wheelchair user or someone with a pram needs step-free access. If the user says nothing about speed, leave speed at 3.
- Unmentioned priorities: 1 (or 2 for safety when walking or cycling).`;

const EXPLAIN_SYSTEM = `You are the analysis step of Wayfinder, a London navigation app. You receive the user's preferences, current conditions and several candidate routes. Each route has deterministic metrics computed from open data and 0-100 scores per dimension, plus an overall score weighted by the user's priorities.

Write a short, honest, practical recommendation.
- Ground every claim in the metrics given. Quote concrete numbers (minutes, % of route lit, recorded incidents within 50 m) rather than vague adjectives. Never invent street names; only use the ones in mainStreets / hotspotStreets.
- Recommend the route with the best overall score unless the user's stated priorities clearly favour another; if you choose differently, say why.
- Crime figures are recorded incidents for one recent month near the route. They describe the area historically and don't predict any one person's risk. Don't sensationalise, and don't call a route "safe" or "dangerous" outright.
- Lighting and street data come from OpenStreetMap and may be incomplete; mention this if coverage is low or lighting is mostly "unknown".
- A score of null (listed in noScore with a reason) means the evidence was unavailable or too thin, not that the route is good or bad on that dimension. Never describe a route as safe, well-lit or undisrupted because data is missing. If one of the user's priorities could not be scored (context.unscoredPriorities), say so plainly in the summary and add it to caveats.
- Any data source in context.dataSources that is not "ok" must be mentioned in caveats.
- Plain British English, friendly and concise. No markdown.`;

async function structured({ system, user, schema, effort, maxTokens = 16000 }) {
  const response = await getClient().beta.messages.create({
    model: config.anthropicModel,
    max_tokens: maxTokens,
    // Opus 5.5 always thinks adaptively; effort controls how much.
    output_config: { effort, format: { type: 'json_schema', schema } },
    // On a safety-classifier refusal, the API re-runs the request on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') throw new Error(`Claude declined: ${response.stop_details?.category ?? 'unknown'}`);
  if (response.stop_reason === 'max_tokens') throw new Error('Claude response was truncated');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

export async function extractPreferencesWithClaude(query, { now, hasUserLocation }) {
  const user = `Current time in London: ${now}.
The user ${hasUserLocation ? 'HAS' : 'has NOT'} shared their device location (if they have, a missing origin means "from here").

User request:
<request>${query}</request>`;
  return structured({ system: EXTRACT_SYSTEM, user, schema: PREFERENCES_SCHEMA, effort: 'low', maxTokens: 8000 });
}

export async function explainWithClaude(payload) {
  const user = `Here is the evidence. Write the recommendation.

<evidence>
${JSON.stringify(payload, null, 1)}
</evidence>`;
  return structured({ system: EXPLAIN_SYSTEM, user, schema: EXPLANATION_SCHEMA, effort: 'medium' });
}

/** Map SDK errors to a short log-friendly reason. */
export function describeAiError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'invalid Anthropic API key';
  if (err instanceof Anthropic.RateLimitError) return 'Anthropic rate limit hit';
  if (err instanceof Anthropic.APIConnectionError) return 'could not reach the Anthropic API';
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}`;
  return err.message;
}
