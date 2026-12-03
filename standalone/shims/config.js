// Browser stand-in for server/src/config.js: the standalone page always runs the
// backend pipeline in demo mode (synthetic data, no network, no AI key).
export const config = {
  port: 0,
  demo: true,
  userAgent: 'Wayfinder standalone demo',
  anthropicModel: 'claude-opus-5-5',
  aiEnabled: false,
  orsApiKey: '',
  tflAppKey: '',
  osrmBase: '',
  overpassUrls: [],
  nominatimUrl: '',
};
export const LONDON_BBOX = [-0.5103, 51.2868, 0.334, 51.6919];
