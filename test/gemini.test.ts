import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { geminiLlm } from '../src/gemini.js';
import { proseSchema } from '../src/prose.js';
import { threadSchema, verdictSchema } from '../src/threads.js';

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

const log = { info() {}, warn() {}, error() {} };
const call = { stage: 'verify', system: 'sys', input: { a: 1 }, schema: verdictSchema, effort: 'low' } as const;

function stub(status: number, payload: unknown) {
  const requests: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init: init! });
    return new Response(JSON.stringify(payload), { status });
  };
  return requests;
}
const reply = (text: string, finishReason = 'STOP') => ({
  candidates: [{ finishReason, content: { parts: [{ text: 'thinking', thought: true }, { text }] } }],
});

test('sends a schema-constrained request without tools and parses the answer', async () => {
  const requests = stub(200, reply('{"verdicts":[]}'));
  assert.deepEqual(await geminiLlm('k', 'm').run(call, log), { verdicts: [] });
  const [{ url, init }] = requests;
  assert.match(url, /models\/m:generateContent$/);
  assert.equal((init.headers as Record<string, string>)['x-goog-api-key'], 'k');
  const body = JSON.parse(init.body as string);
  assert.equal(body.tools, undefined);
  assert.equal(body.generationConfig.responseFormat.text.schema.type, 'object');
});

test('every pipeline schema converts to JSON Schema', async () => {
  for (const schema of [proseSchema, threadSchema, verdictSchema]) {
    stub(200, reply('{}'));
    await assert.rejects(geminiLlm('k').run({ ...call, schema }, log), /does not match the schema/);
  }
});

test('truncated, blocked, malformed and HTTP error answers fail without echoing text', async () => {
  for (const [status, payload] of [
    [200, reply('{"verdicts":[]}', 'MAX_TOKENS')],
    [200, { promptFeedback: { blockReason: 'SAFETY' } }],
    [200, reply('SECRET not json')],
    [400, { error: { message: 'SECRET' } }],
  ] as const) {
    stub(status, payload);
    await assert.rejects(geminiLlm('k').run(call, log), (err: Error) => !err.message.includes('SECRET'));
  }
});
