import { data, runs } from 'eve/events';
import { hasServingContext } from './connections.mjs';

// A bounded stream advances the handle's cursor for the subsequent live
// admission check. A snapshot leaves it unchanged. See docs/terminal.md.
export async function readSessionEvents(session, startIndex, signal) {
  const events = [];
  for await (const event of session.stream({ startIndex, signal, follow: false, reconnect: false }))
    events.push(event);
  return events;
}

export function selections(view) {
  return new Map(data(view, { kind: 'jobber.models' }).map(item => [item.id, item.value]));
}

export function lastContext(view) {
  const run = runs(view).findLast(item => item.turnId && item.modelId && item.usage);
  if (!run) return 'No model input recorded';
  const selected = selections(view).get(run.turnId)?.main;
  const count = run.usage.inputTokens.toLocaleString('en-US');
  const limit = selected?.modelContextWindowTokens;
  const advice = !hasServingContext(selected) ? ''
    : !limit ? ' · Window unknown. Retry or set a verified --context-window.'
    : limit < 64000 ? ' · For long searches, try 64K if memory allows.' : '';
  return 'Last input ' + count + (limit ? ' of ' + limit.toLocaleString('en-US') : '') + ' tokens · ' + run.modelId + advice;
}
