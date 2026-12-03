// Stand-in for @anthropic-ai/sdk. AI is disabled in the standalone demo, so the
// pipeline never calls it; these exist only so server/src/ai/claude.js can load.
class APIError extends Error {}
export default class Anthropic {
  static APIError = APIError;
  static AuthenticationError = class extends APIError {};
  static RateLimitError = class extends APIError {};
  static APIConnectionError = class extends APIError {};
  constructor() {
    throw new Error('Claude is not available in the standalone demo');
  }
}
