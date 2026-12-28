import { buildApp } from './app.js';
import { anthropicLlm } from './llm.js';

const hasCredentials = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const app = await buildApp({
  llm: hasCredentials ? anthropicLlm() : null,
  maxPerHour: Number(process.env.MAX_GENERATIONS_PER_HOUR) || 30,
});
if (!hasCredentials) app.log.warn('ANTHROPIC_API_KEY is not set; generation requests will return 503');

await app.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' });
