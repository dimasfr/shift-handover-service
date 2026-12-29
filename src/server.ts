// Vercel only accepts an entrypoint that imports fastify.
import type { FastifyInstance } from 'fastify';
import { buildApp } from './build-app.js';
import { geminiLlm } from './gemini.js';
import { anthropicLlm } from './llm.js';

// Gemini is used when its key is set; otherwise Anthropic.
const geminiKey = process.env.GEMINI_API_KEY;
const hasAnthropic = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const llm = geminiKey ? geminiLlm(geminiKey) : hasAnthropic ? anthropicLlm() : null;
const app: FastifyInstance = await buildApp({ llm, maxPerHour: Number(process.env.MAX_GENERATIONS_PER_HOUR) || 30 });
if (llm) app.log.info({ model: llm.model }, 'model configured');
else app.log.warn('neither GEMINI_API_KEY nor ANTHROPIC_API_KEY is set; generation requests will return 503');

// Not awaited: Vercel wraps listen(), and awaiting it at module load can leave requests hanging.
app.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' }).catch((err) => {
  app.log.error({ err }, 'server failed to start');
  process.exit(1);
});
