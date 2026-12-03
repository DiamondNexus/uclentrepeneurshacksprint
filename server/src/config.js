// Load the repo-root .env if present (Node >= 20.12). Done here rather than with
// --env-file-if-exists, because `node --watch` crashes when that file is missing.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Central runtime configuration, read from environment variables (see .env.example).
const bool = (v) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

export const config = {
  port: Number(process.env.PORT) || 8787,
  // Demo mode swaps every external provider for deterministic synthetic data,
  // so the whole pipeline runs offline (useful for UI work and tests).
  demo: bool(process.env.WAYFINDER_DEMO) || process.argv.includes('--demo'),
  userAgent: process.env.WAYFINDER_USER_AGENT || 'Wayfinder/0.1 (hackathon prototype)',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
  // The Anthropic SDK also resolves ANTHROPIC_AUTH_TOKEN / `ant auth login` profiles,
  // but we only switch the LLM steps on when a key is explicitly configured.
  aiEnabled: !bool(process.env.WAYFINDER_DISABLE_AI) && Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  orsApiKey: process.env.ORS_API_KEY || '',
  tflAppKey: process.env.TFL_APP_KEY || '',
  osrmBase: process.env.OSRM_BASE_URL || 'https://routing.openstreetmap.de',
  // Tried in order until one returns valid data. overpass-api.de is the main instance;
  // the others are public mirrors (useful when the main one is overloaded or unreachable).
  overpassUrls: (process.env.OVERPASS_URLS || 'https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter,https://overpass.private.coffee/api/interpreter,https://overpass.kumi.systems/api/interpreter')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  nominatimUrl: process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org',
};

// Greater London bounding box [west, south, east, north].
export const LONDON_BBOX = [-0.5103, 51.2868, 0.334, 51.6919];
