import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildApp } from '../src/build-app.js';
import { normalizeEvents, shiftOf, type HandoverRequest } from '../src/input.js';
import type { Llm } from '../src/llm.js';
import { buildProseSources } from '../src/prose.js';
import type { Thread } from '../src/threads.js';

const data = JSON.parse(readFileSync(new URL('../data/events.json', import.meta.url), 'utf8'));
const request = (over: Partial<HandoverRequest> = {}): HandoverRequest => ({
  hotel: data.hotel, events: data.events, proseText: '', morningDate: '2026-05-30', ...over,
});

const thread = (refs: string[], over: Partial<Thread> = {}): Thread => ({
  refs, summary: 'Summary', action: '', priority: 'pending', resolvedBy: null, flags: [], ...over,
});

/** A scripted model, so the rules around it are tested without network access. */
function fakeLlm(threads: Thread[], unsupported: number[] = []): Llm {
  return {
    model: 'fake',
    async run({ stage }) {
      if (stage === 'thread') return { threads } as never;
      return { verdicts: threads.map((_, index) => ({ index, supported: !unsupported.includes(index), problem: 'x' })) } as never;
    },
  };
}

async function post(llm: Llm | null, payload: unknown) {
  const app = await buildApp({ llm, logger: false });
  const res = await app.inject({ method: 'POST', url: '/handover', headers: { 'content-type': 'application/json' }, payload: payload as string });
  return { status: res.statusCode, body: res.json() };
}

test('a shift ends at 07:00 hotel time', () => {
  assert.equal(shiftOf('2026-05-29T23:40:00+08:00', '+08:00'), '2026-05-30');
  assert.equal(shiftOf('2026-05-30T07:00:00+08:00', '+08:00'), '2026-05-30');
  assert.equal(shiftOf('2026-05-30T07:00:01+08:00', '+08:00'), '2026-05-31');
  assert.equal(shiftOf('2026-05-29T17:00:00Z', '+08:00'), '2026-05-30');
});

test('events after the requested shift are excluded', () => {
  const ids = normalizeEvents(request({ morningDate: '2026-05-29' })).sources.map((s) => s.id);
  assert.ok(ids.includes('evt_0017'));
  assert.ok(!ids.includes('evt_0018'));
  assert.ok(!ids.includes('evt_0014'), 'evt_0014 is dated 30 May although listed among 29 May entries');
});

test('empty feed warns instead of reporting all clear', async () => {
  const { status, body } = await post(null, request({ events: [] }));
  assert.equal(status, 200);
  assert.deepEqual(body.items, []);
  assert.match(body.warnings[0], /verify the feed/);
});

test('bad input is rejected with 4xx', async () => {
  for (const bad of ['{', request({ morningDate: '2026-02-30' }), request({ events: [{ id: 'a', timestamp: 'yesterday', description: 'x' }] }), { ...request(), proseText: 5 }]) {
    const { status } = await post(null, bad);
    assert.equal(status, 400);
  }
});

test('model failure is a 502 without handover fields', async () => {
  const llm: Llm = { model: 'fake', run: async () => { throw new Error('boom'); } };
  const { status, body } = await post(llm, request());
  assert.equal(status, 502);
  assert.equal(body.items, undefined);
});

test('a model that drops everything cannot produce an all-clear', async () => {
  const { body } = await post(fakeLlm([]), request());
  const refs = new Set(body.items.flatMap((i: { refs: string[] }) => i.refs));
  assert.ok(refs.has('evt_0026') && refs.has('evt_0002'));
  assert.ok(Object.keys(body.sources).length === refs.size);
});

test('invented numbers and failed verification fall back to source text', async () => {
  const llm = fakeLlm([
    thread(['evt_0002'], { summary: 'Charge SGD 999 to room 112' }),
    thread(['evt_0003'], { summary: 'Passport was scanned' }),
    thread(['evt_9999'], { summary: 'No evidence at all' }),
  ], [1]);
  const { body } = await post(llm, request());
  const text = body.items.map((i: { text: string }) => i.text).join('\n');
  assert.doesNotMatch(text, /999|Passport was scanned|No evidence at all/);
  assert.match(text, /Aircon not cooling/);
});

test('state and resolution follow the thread across nights', async () => {
  const threads = [
    thread(['evt_0008', 'evt_0013'], { resolvedBy: 'evt_0013' }),
    thread(['evt_0010', 'evt_0012'], { resolvedBy: 'evt_0010', priority: 'act' }),
  ];
  const find = (body: { items: { refs: string[]; state: string; priority: string }[] }, id: string) =>
    body.items.find((i) => i.refs.includes(id))!;

  const day29 = (await post(fakeLlm(threads), request({ morningDate: '2026-05-29' }))).body;
  assert.equal(find(day29, 'evt_0013').state, 'newly_resolved');
  assert.equal(find(day29, 'evt_0012').state, 'still_open', 'a disputed charge is not resolved');
  assert.equal(find(day29, 'evt_0012').priority, 'act');

  const day30 = (await post(fakeLlm(threads), request())).body;
  assert.equal(find(day30, 'evt_0013').state, 'resolved_earlier');
});

test('prose excerpts must be verbatim, lines are not lost, and later nights are hidden', () => {
  const prose = '## Morning 28 May\n\nRoom 112 still broken.\n\n312 那个 no-show 已经收费了。\n';
  const entry = (quote: string) => ({ quote, morningDate: '2026-05-28', dateQuote: '## Morning 28 May', operational: true });
  const built = buildProseSources(prose, { entries: [entry('Room 112 still broken.'), entry('Room 112 was fixed.')] }, '2026-05-30');
  assert.deepEqual(built.sources.map((s) => s.text), ['Room 112 still broken.', '312 那个 no-show 已经收费了。']);
  assert.equal(built.rejected, 1);
  assert.equal(buildProseSources(prose, { entries: [entry('Room 112 still broken.')] }, '2026-05-27').sources.length, 0);
});
