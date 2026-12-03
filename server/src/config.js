// Central runtime configuration, read from environment variables (see .env.example).
const bool = (v) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

export const config = {
  port: Number(process.env.PORT) || 8787,
  // Demo mode swaps every external provider for deterministic synthetic data,
  // so the whole pipeline runs offline (useful for UI work and tests).
  demo: bool(process.env.WAYFINDER_DEMO),
  userAgent: process.env.WAYFINDER_USER_AGENT || 'Wayfinder/0.1 (hackathon prototype)',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
  // The Anthropic SDK also resolves ANTHROPIC_AUTH_TOKEN / `ant auth login` profiles,
  // but we only switch the LLM steps on when a key is explicitly configured.
  aiEnabled: !bool(process.env.WAYFINDER_DISABLE_AI) && Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  orsApiKey: process.env.ORS_API_KEY || '',
  tflAppKey: process.env.TFL_APP_KEY || '',
  osrmBase: process.env.OSRM_BASE_URL || 'https://routing.openstreetmap.de',
  overpassUrl: process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter',
  nominatimUrl: process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org',
};

// Greater London bounding box [west, south, east, north].
export const LONDON_BBOX = [-0.5103, 51.2868, 0.334, 51.6919];
