import { autocomplete, isCancel, select, text } from '@clack/prompts';
import { ModelDiscoveryError, discoverModels, languageModels } from '../models/discovery.mjs';
import { modelSettingsReport, readModelSettings, reasoningLevels, updateModelSettings } from '../models/settings.mjs';

// Clack owns rendering, search and cancellation. Load inventory once per refresh,
// then filter locally. https://bomb.sh/docs/clack/packages/prompts/#autocomplete
export async function modelPicker({ input = process.stdin, output = process.stderr, signal } = {}) {
  const io = { input, output, signal };
  const report = modelSettingsReport(readModelSettings());
  const cancelled = () => ({ status: 'cancelled', ...modelSettingsReport(readModelSettings()) });
  output.write('Choose shared settings for subsequent turns. Running turns keep their selected model.\n');
  const role = await select({ ...io, message: 'Model role', options: [
    { value: 'main', label: 'Main model' }, { value: 'deep', label: 'Deep review' },
  ] });
  if (isCancel(role)) return cancelled();
  if (role === 'deep') {
    const mode = await select({ ...io, message: 'Deep review selection',
      initialValue: report.saved.deep.followMain ? 'follow' : 'explicit', options: [
        { value: 'follow', label: 'Follow main model and reasoning' },
        { value: 'explicit', label: 'Choose an explicit model' },
      ] });
    if (isCancel(mode)) return cancelled();
    if (mode === 'follow') return updateModelSettings('deep', { followMain: true });
  }
  const choice = await pickSelection(report.effective[role], io);
  return choice ? updateModelSettings(role, choice) : cancelled();
}

// Collect a complete choice before setup creates any files. Clack highlights
// the first row on Enter, so only a saved selection can start on a model row.
export async function pickSelection(current, { input = process.stdin, output = process.stderr, signal, beforeList } = {}) {
  const io = { input, output, signal };
  if (current) output.write(`Saved: ${current.provider} / ${current.model} (${current.reasoning}).\n`);
  while (true) {
    const provider = await select({ ...io, message: 'Provider connection', initialValue: current?.provider, options: [
      ...(!current ? [{ value: 'cancel', label: 'Cancel setup without saving' }] : []),
      { value: 'openai', label: 'OpenAI (direct API)' }, { value: 'anthropic', label: 'Anthropic (direct API)' },
      { value: 'gateway', label: 'Vercel AI Gateway' },
      ...(!beforeList ? [{ value: 'chatgpt', label: 'ChatGPT (native development only)' }] : []),
    ] });
    if (isCancel(provider) || provider === 'cancel') return null;
    if (beforeList) await beforeList(provider);
    const sameProvider = provider === current?.provider;
    let inventory;
    let model;
    while (true) {
      try {
        inventory = await discoverModels(provider, { signal });
        output.write(`Listed ${inventory.models.length} models from ${inventory.source}. Access and inference are unverified.\n`);
      } catch (error) {
        if (signal?.aborted) return null;
        if (!(error instanceof ModelDiscoveryError)) throw error;
        output.write(`${error.message}\n`);
        if (inventory) output.write(`Using the retained list from ${inventory.observedAt}.\n`);
      }
      // Gateway identifies model types. The menu shows language models, while
      // exact IDs and the current choice remain available outside that view.
      const listed = inventory?.models ?? [];
      const available = inventory ? languageModels(inventory) : [];
      if (available.length !== listed.length) output.write(`Showing ${available.length} language models from ${listed.length} listed models. Exact ID remains available.\n`);
      const rows = new Map(available.map(row => [row.id, row]));
      if (sameProvider && !rows.has(current.model)) rows.set(current.model, { id: current.model, name: current.model });
      const choices = [...rows.values()].map(row => ({ value: { model: row.id }, label: row.id,
        hint: [sameProvider && row.id === current.model ? 'current' : '', row.name !== row.id ? row.name : '', row.type ?? ''].filter(Boolean).join(' · ') }));
      const currentChoice = choices.find(choice => choice.value.model === current?.model)?.value;
      const picked = await autocomplete({ ...io, message: 'Model ID (type to search)', initialValue: sameProvider ? currentChoice : undefined,
        filter: (query, option) => Boolean(option.value.action) || `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(query.toLowerCase()),
        options: [{ value: { action: 'exact' }, label: 'Enter exact model ID' }, ...choices,
          { value: { action: 'refresh' }, label: 'Refresh provider list' }, { value: { action: 'back' }, label: 'Back to providers' }],
      });
      if (isCancel(picked)) return null;
      if (picked.action === 'refresh') continue;
      if (picked.action === 'back') break;
      if (picked.action === 'exact') {
        model = await text({ ...io, message: 'Exact model ID', validate: value => value?.trim() ? undefined : 'Enter the exact model ID.' });
        if (isCancel(model)) return null;
        model = model.trim();
      } else model = picked.model;
      break;
    }
    if (!model) continue;
    const metadata = inventory?.models.find(row => row.id === model);
    const sameModel = sameProvider && model === current.model;
    if (metadata?.contextWindow) output.write(`Provider-listed context window: ${metadata.contextWindow} tokens.\n`);
    if (metadata?.effort) output.write(`Provider-listed effort: ${metadata.effort.join(', ')}. Eve's portable settings and mapping remain separate.\n`);
    else output.write('This listing does not establish supported reasoning settings. Eve and the provider validate the selected setting at runtime.\n');
    const reasoning = await autocomplete({ ...io, message: 'Reasoning (Eve setting)',
      initialValue: sameModel ? current.reasoning : 'provider-default',
      options: reasoningLevels.map(value => ({ value, label: value,
        hint: value === 'provider-default' ? 'Use the provider default' : metadata?.effort ? (metadata.effort.includes(value) ? 'listed by provider' : 'not listed by provider') : 'provider support unverified' })),
    });
    if (isCancel(reasoning)) return null;
    // Keep ordinary selection focused. Explicit metadata remains in models set.
    // https://www.nngroup.com/articles/progressive-disclosure/
    if (sameModel && current.modelContextWindowTokens) output.write('Keeping this model\'s explicit context override.\n');
    return { provider, model, reasoning,
      ...(sameModel && current.modelContextWindowTokens ? { modelContextWindowTokens: current.modelContextWindowTokens } : {}) };
  }
}
