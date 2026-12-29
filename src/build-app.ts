import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { generateHandover, type Handover } from './handover.js';
import { requestSchema } from './input.js';
import type { Llm } from './llm.js';

export interface AppOptions {
  llm: Llm | null;
  logger?: boolean;
  maxPerHour?: number;
}

export async function buildApp({ llm, logger = true, maxPerHour = 30 }: AppOptions) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024, genReqId: () => randomUUID() });
  // Identical input gives an identical answer and costs nothing the second time.
  const cache = new Map<string, Promise<Handover>>();
  let recent: number[] = [];

  // Served by hand: @fastify/static require()s an ES module, which Vercel's loader rejects.
  // Each path stays inside its readFile call, or Vercel's file tracing leaves the file out.
  app.get('/', async (_request, reply) =>
    reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/index.html', import.meta.url))),
  );
  app.get('/app.js', async (_request, reply) =>
    reply.type('text/javascript; charset=utf-8').send(await readFile(new URL('../public/app.js', import.meta.url))),
  );
  app.get('/style.css', async (_request, reply) =>
    reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/style.css', import.meta.url))),
  );

  app.get('/healthz', async () => ({ ok: true, modelConfigured: !!llm }));

  app.get('/sample', async () => {
    const { hotel, events } = JSON.parse(await readFile(new URL('../data/events.json', import.meta.url), 'utf8'));
    return { hotel, events, proseText: await readFile(new URL('../data/night-logs.md', import.meta.url), 'utf8') };
  });

  app.post('/handover', async (request, reply) => {
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message }));
      request.log.warn({ issues }, 'invalid request');
      return reply.code(400).send({ error: 'invalid_request', issues });
    }
    const req = parsed.data;
    const log = request.log.child({ hotelId: req.hotel.id, morningDate: req.morningDate });
    const needsModel = req.events.length > 0 || req.proseText.trim() !== '';
    if (needsModel && !llm) {
      log.error({}, 'no model credentials configured');
      return reply.code(503).send({ error: 'generation_unavailable', requestId: request.id });
    }

    const key = createHash('sha256').update(JSON.stringify([req, llm?.model])).digest('hex');
    let result = cache.get(key);
    log.info({ inputHash: key.slice(0, 12), events: req.events.length, proseChars: req.proseText.length, cached: !!result }, 'handover requested');

    if (!result) {
      if (needsModel) {
        recent = recent.filter((t) => t > Date.now() - 3_600_000);
        if (recent.length >= maxPerHour) return reply.code(429).send({ error: 'rate_limited', requestId: request.id });
        recent.push(Date.now());
      }
      result = generateHandover(req, llm!, log);
      cache.set(key, result);
      if (cache.size > 100) cache.delete(cache.keys().next().value!);
    }

    try {
      return await result;
    } catch (err) {
      cache.delete(key);
      log.error({ err }, 'handover generation failed');
      // Deliberately carries no items/warnings, so it cannot be mistaken for a quiet night.
      return reply.code(502).send({ error: 'generation_failed', requestId: request.id });
    }
  });

  return app;
}
