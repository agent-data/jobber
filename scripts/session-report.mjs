import { sessionCosts } from './session-pricing.mjs';
import { calls, emptySessionView, foldEvents, runs, usage } from 'eve/events';
import { lastContext, selections } from '../models/context.mjs';

function tokens({ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }) {
  const count = value => value.toLocaleString('en-US');
  return count(inputTokens) + ' input · ' + count(outputTokens) + ' output · '
    + count(cacheReadTokens) + ' cache read · ' + count(cacheWriteTokens) + ' cache write';
}

// The parent already includes delegated charges. Use child events only for
// attribution when a single observed model handled this particular review.
async function reviewerModels(events, parent) {
  const models = new Map();
  if (!parent) return models;
  for (const event of events) {
    if (event.type !== 'child.opened' || event.data.name !== 'posting_reviewer') continue;
    const id = event.data.owner.callId;
    if (!id || models.has(id)) continue;
    const observed = new Set();
    try {
      for await (const item of parent.agent(event).stream({ follow: false, reconnect: false }))
        if (item.type === 'model.started') observed.add(item.data.modelId);
    } catch {
      // Child retention/access is independent of recorded parent usage.
      continue;
    }
    models.set(id, [...observed].join(', '));
  }
  return models;
}

export async function sessionReport(events, parent) {
  const view = foldEvents(emptySessionView(), events);
  const byRun = new Map(runs(view).map(run => [run.runId, run]));
  const byCall = new Map(calls(view).map(call => [call.callId, call]));
  const reviewers = await reviewerModels(events, parent);
  const choices = selections(view);
  const records = [];
  // HTTP replay can overlap. Only charge a durable fact position once.
  const seen = new Set();
  for (const event of events) {
    if (event.type !== 'usage.recorded') continue;
    const { line, index } = event.meta.position;
    const key = line + '/' + index;
    if (seen.has(key)) continue;
    seen.add(key);
    const { owner, usage: amount } = event.data;
    const run = byRun.get(owner?.runId);
    const call = byCall.get(owner?.callId);
    const pinned = choices.get(run?.turnId ?? call?.turnId);
    const selection = run?.turnId ? pinned?.main : call?.name === 'review_quick' ? pinned?.quick : undefined;
    const role = call?.name ?? (run?.turnId ? 'main' : 'other');
    const model = run?.modelId ?? reviewers.get(call?.callId) ?? selection?.model ?? 'model unavailable';
    const label = role + ' · ' + (selection?.provider ?? 'connection unavailable') + ' · ' + model;
    records.push({ label, role, model, selection, amount });
  }
  const groups = new Map();
  for (const { label, amount } of records) {
    const group = groups.get(label) ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    for (const field of Object.keys(group)) group[field] += amount[field];
    groups.set(label, group);
  }
  return [
    lastContext(view),
    'Session usage · ' + tokens(usage(view).total),
    ...Array.from(groups, ([label, group]) => label + ' · ' + tokens(group)),
    await sessionCosts(records),
    'Parent totals include recorded reviews once. Missing cache details can appear as zero.',
    'Excludes separate scheduled sessions, Hindsight and agent-data.',
  ].join('\n');
}
