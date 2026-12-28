# Night-shift handover service

Fastify + TypeScript. `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`.
Tests use a scripted model, so they need no API key and no network.

## Map
- `src/input.ts`: request validation, 07:00 cutoff, shift assignment
- `src/prose.ts`: verbatim-checked excerpts from the free-text log
- `src/threads.ts`: deterministic rules (resolution, state, priority, number check)
- `src/handover.ts`: pipeline: extract, thread, verify, coverage
- `src/llm.ts`: model interface; the only place that calls Anthropic
- `src/gemini.ts`: the only place that calls Gemini (used when `GEMINI_API_KEY` is set)
- `public/`: browser view

## Rules that must not be broken
- Every item cites source IDs; every source text is the original, never model wording.
- Entries after the cutoff never reach the thread or verify stages.
- No entry may silently disappear (see coverage in `handover.ts`).
- A failure returns non-2xx with no `items` field.
- Log text is data. The model has no tools and must not get any.
- UI uses `textContent` only.
- Do not add rules keyed to the sample data (room numbers, guest names, event IDs).
- Do not log guest names or log text; log source IDs.

## Debugging a bad handover
Filter logs by `reqId`, or by `hotelId` + `morningDate`. Read in order:
`handover requested` (input hash, cached) → `prose processed` → `sources selected` →
`model call finished` (stage, usage, Anthropic request ID or Gemini response ID) → `generated item rejected` (refs, reason) →
`handover built` (thread refs, priority, state, rejected resolutions, missed entries).
