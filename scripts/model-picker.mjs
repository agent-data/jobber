import { autocomplete, isCancel, select, text } from '@clack/prompts';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { accountProgress, login, loginStep } from './chatgpt-login.mjs';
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
// the first enabled row. Keep a neutral row until the first deliberate choice.
// https://github.com/bombshell-dev/clack/blob/50c8ea04ac165df77a874af54ec8ff0cdc135453/packages/core/src/prompts/select.ts#L24-L46
export async function pickSelection(current, { input = process.stdin, output = process.stderr, signal, beforeList } = {}) {
  const io = { input, output, signal };
  if (current) output.write(`Current choice: ${current.provider} / ${current.model} (${current.reasoning}).\n`);
  while (true) {
    const provider = await select({ ...io, message: 'Provider connection', initialValue: current?.provider, options: [
      ...(!current ? [{ value: 'choose', label: 'Use the arrow keys to choose a provider' }] : []),
      { value: 'openai', label: 'OpenAI (direct API)' }, { value: 'anthropic', label: 'Anthropic (direct API)' },
      { value: 'gateway', label: 'Vercel AI Gateway (credits)' },
      { value: 'chatgpt', label: 'ChatGPT (eligible plan, separate from API billing)' },
    ] });
    if (isCancel(provider)) return null;
    if (provider === 'choose') continue;
    const plan = provider === 'chatgpt';
    const direct = !plan && provider !== 'gateway';
    const base = provider.toUpperCase() + '_BASE_URL';
    const custom = direct && !publicBase(provider, privateInput(base));
    if (plan) output.write('Listing can renew your login. A completed sign-in survives cancellation. Hindsight signs in separately.\n');
    if (custom) output.write('Custom ' + base + ' configured. Use an exact model ID. Public discovery is disabled.\n');
    // The picker can open with a key already present. A list request must be
    // deliberate even then, and must never describe a custom endpoint.
    const listSource = plan ? 'account models (may renew login)' : direct
      ? 'models with ' + provider.toUpperCase() + '_API_KEY' : 'models from the public Gateway catalog';
    let refresh = false;
    const sameProvider = provider === current?.provider;
    let inventory;
    let model;
    while (true) {
      if (refresh) {
        try {
          const list = signal => discoverModels(provider, { signal });
          inventory = plan ? await accountProgress('Reading ChatGPT account models', list, signal) : await list(signal);
          output.write(`Listed ${inventory.models.length} models from ${inventory.source}. Access and inference are unverified.\n`);
        } catch (error) {
          if (signal?.aborted) return null;
          if (!(error instanceof ModelDiscoveryError)) throw error;
          output.write(error.message + (plan ? ' ' + loginStep : '') + '\n');
          if (inventory) output.write(`Using the retained list from ${inventory.observedAt}.\n`);
        }
      }
      // Gateway identifies model types. The menu shows language models, while
      // exact IDs and the current choice remain available outside that view.
      const listed = inventory?.models ?? [];
      const available = inventory ? languageModels(inventory) : [];
      if (available.length !== listed.length) output.write(`Showing ${available.length} language models from ${listed.length} listed models. Exact ID remains available.\n`);
      const rows = new Map(available.map(row => [row.id, row]));
      if (sameProvider && !rows.has(current.model)) rows.set(current.model, { id: current.model, name: current.model });
      const choices = [...rows.values()].map(row => ({ value: { model: row.id }, label: row.id,
        hint: [sameProvider && row.id === current.model ? (available.includes(row) ? 'current' : 'saved, not in this list') : '', row.name !== row.id ? row.name : '', row.type ?? ''].filter(Boolean).join(' · ') }));
      const currentChoice = choices.find(choice => choice.value.model === current?.model)?.value;
      const picked = await autocomplete({ ...io, message: 'Model ID (type to search)', initialValue: sameProvider ? currentChoice : undefined,
        filter: (query, option) => Boolean(option.value.action) || `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(query.toLowerCase()),
        options: [{ value: { action: 'exact' }, label: 'Enter exact model ID' }, ...choices,
          ...(custom ? [] : [{ value: { action: 'refresh' }, label: (inventory ? 'Refresh ' : 'List ') + listSource }]),
          ...(plan ? [{ value: { action: 'login' }, label: 'Sign in to ChatGPT privately and list account models' }] : []),
          { value: { action: 'back' }, label: 'Back to providers' }],
      });
      if (isCancel(picked)) return null;
      if (picked.action === 'refresh') {
        // Exact entry needs no account call. Ask for a missing direct key
        // only on explicit public discovery. See docs/model-controls.md.
        if (direct) await beforeList?.(provider);
        refresh = true;
        continue;
      }
      if (picked.action === 'login') {
        try {
          await login();
          output.write('ChatGPT sign-in complete. The connection remains if you cancel setup. Hindsight authorization is separate.\n');
          refresh = true;
        } catch (error) {
          output.write(error.message + '\n');
          refresh = false;
        }
        continue;
      }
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
    output.write('Choose a model that supports this API, tools and structured output for quick review. Listing alone cannot verify support.\n');
    let speed;
    if (provider === 'gateway' && (metadata?.priority || (sameModel && current.speed))) {
      speed = await select({ ...io, message: 'Gateway speed', initialValue: sameModel ? current.speed : 'standard',
        options: [{ value: 'standard', label: 'Standard' },
          { value: 'fast', label: 'Fast (request priority, may cost more)' }] });
      if (isCancel(speed)) return null;
    }
    if (plan && model.trim().endsWith('-fast')) output.write('Eve requests priority for this ChatGPT ID. Plan usage can differ.\n');
    const reasoning = await autocomplete({ ...io, message: 'Reasoning (Eve setting)',
      initialValue: sameModel ? current.reasoning : 'provider-default',
      options: reasoningLevels.map(value => ({ value, label: value,
        hint: value === 'provider-default' ? 'Use the provider default' : metadata?.effort ? (metadata.effort.includes(value) ? 'listed by provider' : 'not listed by provider') : 'provider support unverified' })),
    });
    if (isCancel(reasoning)) return null;
    // Keep ordinary selection focused. Explicit metadata remains in models set.
    // https://www.nngroup.com/articles/progressive-disclosure/
    if (sameModel && current.modelContextWindowTokens) output.write('Keeping this model\'s explicit context override.\n');
    return { provider, model, reasoning, ...(speed ? { speed } : {}),
      ...(sameModel && current.modelContextWindowTokens ? { modelContextWindowTokens: current.modelContextWindowTokens } : {}) };
  }
}
