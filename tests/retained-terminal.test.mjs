import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sessionReport } from '../scripts/session-report.mjs';
import { estimate } from '../scripts/session-pricing.mjs';

const capture = process.env.JOBBER_RETAINED_TERMINAL_EVENTS;
const prices = process.env.JOBBER_RETAINED_TERMINAL_PRICES;
const expected = process.env.JOBBER_EXPECTED_MAIN_USD;
const history = () => readFileSync(capture, 'utf8').trim().split('\n').map(JSON.parse);

// Use a real, non-overlapping slice with both reviews and no price or route
// metadata. Independently count the original charges before replaying twice.
test('usage keeps the main conversation and both reviews once across overlapping replay', {
  skip: !capture && 'Set JOBBER_RETAINED_TERMINAL_EVENTS to a private JSONL review capture.',
}, async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Offline replay'); });
  const events = history();
  const charges = events.filter(event => event.type === 'usage.recorded');
  assert.ok(charges.length > 0);
  const total = field => charges.reduce((sum, charge) => sum + charge.data.usage[field], 0).toLocaleString('en-US');
  const report = await sessionReport(events.concat(events));
  assert.ok(report.includes('Session usage · ' + total('inputTokens') + ' input · ' + total('outputTokens') +
    ' output · ' + total('cacheReadTokens') + ' cache read · ' + total('cacheWriteTokens') + ' cache write'));
  for (const role of ['main', 'review_quick', 'review_deep']) assert.ok(report.includes('\n' + role + ' · '));
  assert.ok(report.includes('Cost unavailable for ' + charges.length + ' records.'));
  assert.ok(report === await sessionReport(events));
  assert.equal(fetch.mock.callCount(), 0);
});

test('retained main charges match independently checked estimates at the captured rates', {
  skip: !(capture && prices && expected) && 'Supply private terminal events, observed prices and expected per-call USD.',
}, () => {
  const events = history();
  const catalog = JSON.parse(readFileSync(prices, 'utf8'));
  const amounts = events.filter(event => event.type === 'usage.recorded' && event.data.owner?.runId);
  const models = new Set(events.filter(event => event.type === 'model.started').map(event => event.data.modelId));
  assert.equal(models.size, 1);
  const rates = catalog.models.find(row => models.has(row.provider + '/' + row.id));
  assert.ok(rates?.cost && amounts.length > 0);
  const dollars = expected.split(',').map(Number);
  assert.equal(dollars.length, amounts.length);
  for (const [index, event] of amounts.entries())
    assert.ok(Math.abs(estimate(rates.cost, event.data.usage) - dollars[index]) < 1e-10);
});
