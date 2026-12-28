import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildProseSources } from '../src/prose.js';

function shiftOf(heading: string, modelDate: string, morningDate: string) {
  const entries = [{ quote: 'Lift is stuck.', morningDate: modelDate, dateQuote: heading, operational: true }];
  const { sources, excludedLater } = buildProseSources(`## ${heading}\nLift is stuck.`, { entries }, morningDate);
  return excludedLater ? 'later' : sources[0].shift;
}

test('a year the log does not state is taken from the handover date, not the model', () => {
  assert.equal(shiftOf('Thu 28 May', '2020-05-28', '2026-05-30'), '2026-05-28');
  assert.equal(shiftOf('31 Dec', '2027-12-31', '2027-01-02'), '2026-12-31');
  assert.equal(shiftOf('31 May', '2020-05-31', '2026-05-30'), 'later');
});

test('a year the log states is kept', () => {
  assert.equal(shiftOf('28 May 2025', '2025-05-28', '2026-05-30'), '2025-05-28');
});
