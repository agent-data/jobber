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

// Clack's select highlights the first row. A provider without a saved
// choice needs an explicit answer. https://bomb.sh/docs/clack/packages/prompts/#text
export async function chooseProvider(message, choices, io) {
  const match = input => choices.find(([id], index) =>
    input?.trim() === String(index + 1) || input?.trim().toLowerCase() === id);
  io.output.write(choices.map(([, label], i) => '  ' + (i + 1) + '. ' + label).join('\n') + '\n');
  const answer = await text({ ...io, message: message + ' · enter a number',
    validate: value => match(value) ? undefined : 'Choose a number from 1 to ' + choices.length + '.' });
  return isCancel(answer) ? answer : match(answer)[0];
}

export async function pickSelection(current, io = {}) {
  const picked = await pickModelChoice(current, io);
  return picked ? tuneSelection(picked.choice, picked.metadata, io) : null;
}

// Authentication and discovery precede the searchable list, as in Eve's login
// flow. Manual IDs still need no account request. See docs/model-controls.md.
export async function pickModelChoice(current, { input = process.stdin, output = process.stderr, signal, beforeList, memoryProvider, memoryCredential, inventory: initialInventory } = {}) {
  const io = { input, output, signal };
  let signedIn = false;
  if (current) output.write(`Current choice: ${current.provider} / ${current.model} (${current.reasoning}).\n`);
  while (true) {
    const providers = [
      ['openai', 'OpenAI · API key for account models'], ['anthropic', 'Anthropic · API key for account models'],
      ['gateway', 'Vercel AI Gateway · browse public models, use credits'], ['chatgpt', 'ChatGPT · sign in with an eligible plan'],
    ];
    const provider = memoryProvider ?? (current ? await select({ ...io, message: 'Provider connection', initialValue: current.provider,
      options: providers.map(([value, label]) => ({ value, label })) })
      : await chooseProvider(beforeList ? 'Choose a model provider' : 'Provider connection', providers, io));
    if (isCancel(provider)) return null;
    const plan = provider === 'chatgpt';
    const direct = !plan && provider !== 'gateway';
    const base = provider.toUpperCase() + '_BASE_URL';
    const custom = direct && (memoryProvider && memoryCredential !== provider.toUpperCase() + '_API_KEY' || !['openai', 'anthropic'].includes(provider) || !publicBase(provider, privateInput(base)));
    if (plan) output.write('Listing can renew your login. A completed sign-in survives cancellation. Hindsight signs in separately.\n');
    if (custom && memoryProvider) output.write('Separate memory connection. Use its exact model ID.\n');
    else if (custom) output.write('Custom ' + base + ' configured. Use an exact model ID. Public discovery is disabled.\n');
    // The picker can open with a key already present. A list request must be
    // deliberate even then, and must never describe a custom endpoint.
    const listSource = plan ? 'account models (may renew login)' : direct
      ? 'models with ' + provider.toUpperCase() + '_API_KEY' : 'models from the public Gateway catalog';
    let refresh = false;
    const sameProvider = provider === current?.provider;
    let inventory = !custom && initialInventory?.provider === provider ? initialInventory : undefined;
    let model;
    while (true) {
      if (refresh) {
        try {
          const list = signal => discoverModels(provider, { signal });
          inventory = plan ? await accountProgress('Reading ChatGPT account models', list, signal) : await list(signal);
          if (plan) signedIn = true;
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
      if (inventory?.provider === 'gateway')
        output.write('Gateway base rates in USD per million tokens (input / output). Rates may vary by provider or context length.\n');
      const rows = new Map(available.map(row => [row.id, row]));
      if (!beforeList && sameProvider && !rows.has(current.model)) rows.set(current.model, { id: current.model, name: current.model });
      const choices = [...rows.values()].map(row => ({ value: { model: row.id }, label: row.id,
        hint: [sameProvider && row.id === current.model ? (available.includes(row) ? 'current' : 'saved, not in this list') : '', row.name !== row.id ? row.name : '', row.details].filter(Boolean).join(' · ') }));
      const currentChoice = choices.find(choice => choice.value.model === current?.model)?.value;
      const options = [...choices,
        ...(plan ? [{ value: { action: 'login' }, label: 'Sign in to ChatGPT privately and list account models' }] : []),
        ...(custom ? [] : [{ value: { action: 'refresh' }, label: (inventory ? 'Refresh ' : 'List ') + listSource }]),
        { value: { action: 'exact' }, label: 'Enter exact model ID' },
        { value: { action: 'back' }, label: memoryProvider ? 'Back to memory' : 'Back to providers' }];
      const picked = beforeList && !choices.length
        ? await select({ ...io, message: memoryProvider ? 'Choose a memory model' : 'Choose a model', options })
        : await autocomplete({ ...io, message: 'Model ID (type to search)',
        initialValue: currentChoice, options,
        filter: (query, option) => `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(query.toLowerCase()),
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
          signedIn = true;
          output.write('ChatGPT sign-in complete. The connection remains if you cancel setup. Hindsight authorization is separate.\n');
          refresh = true;
        } catch (error) {
          output.write(error.message + '\n');
          refresh = false;
        }
        continue;
      }
      if (picked.action === 'back') { if (memoryProvider) return null; break; }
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
    // A new model uses Eve's default. Keep overrides only for the same ID
    // and connection. https://eve.dev/docs/agent-config#reasoning-effort
    const choice = sameModel ? current : { provider, model, reasoning: 'provider-default' };
    return { choice, metadata, signedIn, inventory };
  }
}

export async function tuneSelection(current, metadata, { input = process.stdin, output = process.stderr, signal } = {}) {
  const io = { input, output, signal };
  const { provider, model } = current;
  if (metadata?.contextWindow) output.write(`Provider-listed context window: ${metadata.contextWindow} tokens.\n`);
  if (metadata?.effort) output.write(`Provider-listed effort: ${metadata.effort.join(', ')}. Eve's portable settings and mapping remain separate.\n`);
  else output.write('This listing does not establish supported reasoning settings. Eve and the provider validate the selected setting at runtime.\n');
  output.write('Choose a model that supports this API, tools and structured output for quick review. Listing alone cannot verify support.\n');
  let speed;
  if (provider === 'gateway' && (metadata?.priority || current.speed)) {
    speed = await select({ ...io, message: 'Gateway speed', initialValue: current.speed ?? 'standard',
      options: [{ value: 'standard', label: 'Standard' },
        { value: 'fast', label: 'Fast (request priority, may cost more)' }] });
    if (isCancel(speed)) return null;
  }
  if (provider === 'chatgpt' && model.trim().endsWith('-fast')) output.write('Eve requests priority for this ChatGPT ID. Plan usage can differ.\n');
  const reasoning = await autocomplete({ ...io, message: 'Reasoning (Eve setting)',
    initialValue: current.reasoning,
    options: reasoningLevels.map(value => ({ value, label: value,
      hint: value === 'provider-default' ? 'Use the provider default' : metadata?.effort ? (metadata.effort.includes(value) ? 'listed by provider' : 'not listed by provider') : 'provider support unverified' })),
  });
  if (isCancel(reasoning)) return null;
  return { ...current, reasoning, ...(speed ? { speed } : {}) };
}
