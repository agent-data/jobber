// models.dev v1 amounts are USD per million tokens. Input includes both
// cache categories. Choose a tier per native charge, before aggregation.
export function estimate(cost, amount) {
  if (!cost || cost.reasoning !== undefined || (cost.context_over_200k && !cost.tiers?.length)) return;
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = amount;
  const uncached = inputTokens - cacheReadTokens - cacheWriteTokens;
  if (uncached < 0 || !(inputTokens + outputTokens)) return;
  let prices = cost;
  if (cost.tiers !== undefined) {
    if (!Array.isArray(cost.tiers)) return;
    for (const row of cost.tiers) {
      if (row?.tier?.type !== 'context' || !Number.isFinite(row.tier.size)) return;
      if (inputTokens > row.tier.size && (prices === cost || row.tier.size > prices.tier.size)) prices = row;
    }
  }
  let total = 0;
  for (const [kind, count] of [['input', uncached], ['output', outputTokens], ['cache_read', cacheReadTokens], ['cache_write', cacheWriteTokens]]) {
    if (!count) continue;
    if (!Number.isFinite(prices[kind]) || prices[kind] < 0) return;
    total += count * prices[kind];
  }
  return total / 1_000_000;
}

function canEstimate({ amount, role, selection, model }) {
  // Decision calls omit cache fields, and child charges may aggregate multiple requests.
  return amount.costUsd === undefined && role === 'main' && selection?.direct &&
    (model === selection.model || model === selection.provider + '/' + selection.model);
}

async function publicRates() {
  try {
    const response = await fetch('https://models.dev/api.json?type=all', {
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) { await response.body?.cancel(); return; }
    return await response.json();
  } catch {
    // An unavailable optional catalog must not block the native usage report.
  }
}

export async function sessionCosts(records) {
  if (!records.length) return 'No model charges recorded.';
  const requested = records.some(canEstimate);
  const prices = requested ? await publicRates() : undefined;
  let reported = 0, estimated = 0, known = 0, priced = 0;
  for (const record of records) {
    const { amount, selection } = record;
    if (amount.costUsd !== undefined) {
      reported += amount.costUsd;
      known++;
    } else if (prices && canEstimate(record)) {
      const row = prices[selection.provider]?.models?.[selection.model];
      if (row?.id !== selection.model) continue;
      const dollars = estimate(row.cost, amount);
      if (dollars !== undefined) { estimated += dollars; priced++; }
    }
  }
  const usd = value => '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 10 });
  const missing = records.length - known - priced;
  return [
    'Recorded USD ' + (known ? usd(reported) : 'unavailable') + ' (' + known + ' records)',
    'Estimated USD ' + (priced ? usd(estimated) : 'unavailable') + ' (' + priced + ' records)',
    missing ? 'Cost unavailable for ' + missing + ' records. Amounts are partial.' : 'Model cost ' + usd(reported + estimated) + (priced ? ' including estimates' : ' recorded'),
    ...(requested ? [prices ? 'Public text rates from models.dev, retrieved ' + new Date().toISOString().slice(0, 10) : 'Could not load models.dev rates. Retry for estimates.'] : []),
  ].join('\n');
}
