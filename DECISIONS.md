# Decisions

## Built, and deliberately skipped
Built: `POST /handover`, browser view with source inspection, three-stage model pipeline with
deterministic checks around it, structured logs, focused tests.

Skipped:
- **Database / stored thread history.** Each request carries the full history, so the service is stateless. Threads are rebuilt every time.
- **Authentication.** The endpoint is public. Only a global hourly generation cap and input size limits protect the API key. Production needs per-hotel auth before real guest data.
- **Persistent cache.** Identical requests are cached in memory; a restart clears it.
- **Queue / scheduled nightly runs**, prompt evals, React, UI polish.

## Reconciliation across nights
Each entry gets a shift: the morning on which its night ended (07:00 hotel time). Later entries are
dropped before any thread is built. A model groups entries into issues, because matching "the leak"
across nights and languages needs language understanding. Code then decides:

- A proposed resolution is rejected if the resolving entry is marked unresolved/pending, or a later entry in the thread is still open (a disputed charge reopens).
- `state`: open and opened earlier = `still_open`; open and opened tonight = `new_tonight`; resolved tonight = `newly_resolved` (or `new_tonight` if also opened tonight); resolved before = `resolved_earlier`.

## Grounding and incomplete or contradictory input
1. Prose excerpts must be exact substrings of the log. Others are discarded, and uncovered lines are shown as written.
2. A prose entry's date is kept only if the log contains the text stating it. Otherwise it is warned as undated.
3. Cited IDs must exist; a thread with no evidence is discarded.
4. Every number in generated text must occur in the cited sources.
5. A second model call audits each item against only its cited sources.
6. An item failing 4 or 5 is replaced by the original source text.
7. Every entry must appear in some item, so text inside a log cannot produce an "all clear".
8. Model or parsing failure returns 502 with no handover fields.

**Limits.** Step 5 is a model judging a model, so it can miss things. Step 4 does not check that a number
is attached to the right fact, or numbers written as words. Grouping and priority are model judgments:
two issues could be merged, or an urgent one ranked low. Contradictions are only flagged if the model
notices them (apart from the resolution rules). Undated prose could belong to a later night; it is warned.

## Unseen input
Nothing is keyed to the sample. Untested: other log heading styles, very long logs, multiple hotels'
conventions. Limits: 500 events, 50,000 characters of prose, 256 KB body.

## Where AI helped, and what I verified
The code was written with Claude Code. `npm test` covers the deterministic rules with a scripted model.
**TODO (author):** one AI claim or code change you checked yourself: what you checked it against, the
command you ran, the result, and the fix commit if any.

## Hours 3 to 6
- A golden set of expected facts per sample morning, run repeatedly to measure missed and unsupported claims.
- Store threads per hotel so an issue keeps its identity and the manager can close it.
- Per-hotel auth, persistent cache, alerting on fallback and rejection rates.

## One thing that surprised me
**TODO (author).**
