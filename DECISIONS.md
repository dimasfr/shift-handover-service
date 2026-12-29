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

**The claim:** Claude said the project was ready for Vercel. A local `vercel build` passed, the built
server answered every page with 200, and all tests were green.

**What I checked it against:** the real deployment. I opened the site and got a 500
(`FUNCTION_INVOCATION_FAILED`). The Vercel runtime log showed `ERR_REQUIRE_ESM`: `@fastify/static`
`require()`s an ES-module-only package. Plain Node allows that, Vercel's loader does not, so the local
test could not have caught it.

**Reproducing it:** Claude ran the built server with the same restriction,
`node --no-experimental-require-module dist/server.js`, and got the same error.

**Fix:** `0137c2b` removes `@fastify/static` and serves the three files with plain routes. That was not
enough: requests then hung. `a54dc06` stops awaiting `listen()` and pins Node to 22. After that,
`/healthz` on the live site returned `{"ok":true,"modelConfigured":true}`. Both changes went out
together, so I don't know which one cured the hang.

The lesson for me: "it works locally" only says something about local.

## Hours 3 to 6
- A golden set of expected facts per sample morning, run repeatedly to measure missed and unsupported claims.
- Store threads per hotel so an issue keeps its identity and the manager can close it.
- Per-hotel auth, persistent cache, alerting on fallback and rejection rates.

## One thing that surprised me
A handover can be faithful to every source and still be wrong about today.

In a run of the 30 May sample on the live site (29 December 2026), the room 208 guest with the jammed
safe came out as **act now**: open the safe before they leave for their flight. The log entry is real,
but it was written on the night of 27 May, and the flight was "tomorrow morning", which means 28 May.
Nobody ever logged the outcome, so the service kept the issue open and passed "tomorrow" along as if it
were still ahead. It did carry an `ambiguous_date` flag, but a tired manager could easily send
maintenance to a room whose guest left two days ago.

Not losing entries was the goal, and that part worked. Knowing when an entry has gone stale is a
separate problem that this version does not solve. The fix I would try first: resolve words like
"tomorrow" against the date of the night they were written, and say "was due to leave 28 May, outcome
not recorded".
