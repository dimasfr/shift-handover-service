import { normalizeEvents, type HandoverRequest, type Source } from './input.js';
import type { Llm, Log } from './llm.js';
import { buildProseSources, PROSE_SYSTEM, proseSchema } from './prose.js';
import {
  fallbackThread, sortItems, THREAD_SYSTEM, threadSchema, toItem, unsupportedNumbers,
  VERIFY_SYSTEM, verdictSchema, type Item, type Thread,
} from './threads.js';

export interface Handover {
  morningDate: string;
  items: Item[];
  sources: Record<string, { text: string; kind: string; shift: string | null; timestamp: string | null; room: string | null }>;
  warnings: string[];
}

export async function generateHandover(req: HandoverRequest, llm: Llm, log: Log): Promise<Handover> {
  const { morningDate } = req;
  const events = normalizeEvents(req);
  const warnings = [...events.warnings];
  let sources: Source[] = events.sources;

  if (req.proseText.trim()) {
    const extracted = await llm.run(
      { stage: 'extract', system: PROSE_SYSTEM, input: { log: req.proseText }, schema: proseSchema, effort: 'low' },
      log,
    );
    const prose = buildProseSources(req.proseText, extracted, morningDate);
    const taken = new Set(sources.map((s) => s.id));
    for (const s of prose.sources) while (taken.has(s.id)) s.id += '_log';
    sources = [...sources, ...prose.sources];
    warnings.push(...prose.warnings);
    log.info({ proseSources: prose.sources.length, rejectedQuotes: prose.rejected, excludedLater: prose.excludedLater }, 'prose processed');
  }

  log.info({ included: sources.map((s) => s.id), excludedAfterCutoff: events.excluded }, 'sources selected');

  if (!sources.length) {
    warnings.push(
      !req.events.length && !req.proseText.trim()
        ? 'No input received; verify the feed.'
        : `No entries up to 07:00 on ${morningDate}; verify the feed.`,
    );
    return { morningDate, items: [], sources: {}, warnings };
  }
  if (!sources.some((s) => s.shift === morningDate)) {
    warnings.push(`No entries for the shift ending ${morningDate}; verify the feed. Items below are from earlier nights.`);
  }

  const byId = new Map(sources.map((s) => [s.id, s]));
  const proposed = await llm.run(
    { stage: 'thread', system: THREAD_SYSTEM, input: { handoverMorning: morningDate, timezone: req.hotel.timezone, sources }, schema: threadSchema, effort: 'medium' },
    log,
  );

  // Drop references to sources that do not exist; a thread left with none has no evidence.
  const threads: Thread[] = [];
  for (const t of proposed.threads) {
    const refs = [...new Set(t.refs)].filter((id) => byId.has(id));
    const unknown = t.refs.filter((id) => !byId.has(id));
    if (unknown.length) log.warn({ unknown }, 'model cited unknown sources');
    if (refs.length) threads.push({ ...t, refs });
    else log.warn({ unknown }, 'thread without evidence discarded');
  }

  const citedBy = (t: Thread) => t.refs.map((id) => byId.get(id)!);
  const rejected = new Map<number, string>();
  threads.forEach((t, i) => {
    const bad = unsupportedNumbers(t, citedBy(t), morningDate);
    if (bad.length) rejected.set(i, `numbers not found in the sources: ${bad.join(', ')}`);
  });

  if (threads.length) {
    const audit = await llm.run(
      {
        stage: 'verify',
        system: VERIFY_SYSTEM,
        input: { handoverMorning: morningDate, items: threads.map((t, index) => ({ index, summary: t.summary, action: t.action, flags: t.flags, sources: citedBy(t) })) },
        schema: verdictSchema,
        effort: 'low',
      },
      log,
    );
    const verdicts = new Map(audit.verdicts.map((v) => [v.index, v]));
    threads.forEach((_, i) => {
      const v = verdicts.get(i);
      if (!v?.supported) rejected.set(i, v?.problem || 'not confirmed by the verification step');
    });
  }

  const checked = threads.map((t, i) => {
    const reason = rejected.get(i);
    if (!reason) return t;
    log.warn({ refs: t.refs, reason }, 'generated item rejected, showing source text');
    return fallbackThread(citedBy(t), 'Automatic summary failed verification.');
  });
  if (rejected.size) warnings.push(`${rejected.size} item(s) failed verification and show the original text instead.`);

  // Coverage: no entry may disappear, whatever the model (or text inside a source) says.
  const used = new Set(checked.flatMap((t) => t.refs));
  const missed = sources.filter((s) => !used.has(s.id));
  for (const s of missed) checked.push(fallbackThread([s], 'This entry was not summarised.'));
  if (missed.length) warnings.push(`${missed.length} entry(ies) were not summarised and are listed as written.`);

  const rejections: string[] = [];
  const items = sortItems(checked.map((t) => toItem(t, byId, morningDate, rejections)));
  log.info(
    { threads: items.map((i) => ({ refs: i.refs, priority: i.priority, state: i.state, flags: i.flags.map((f) => f.kind) })), rejections, missed: missed.map((s) => s.id) },
    'handover built',
  );

  const referenced = new Set(items.flatMap((i) => i.refs));
  return {
    morningDate,
    items,
    sources: Object.fromEntries(
      sources.filter((s) => referenced.has(s.id)).map((s) => [s.id, { text: s.text, kind: s.kind, shift: s.shift, timestamp: s.timestamp, room: s.room }]),
    ),
    warnings,
  };
}
