import catalog from '../models/public-catalog.json' with { type: 'json' };
import { withListedCapacity } from './model-readiness.mjs';
import { providers } from '../models/native.mjs';
import { autocomplete, isCancel, select, text } from '@clack/prompts';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { accountProgress, login } from './chatgpt-login.mjs';
import { ModelDiscoveryError, describe, discoverModels, gatewayDefault, languageModels } from '../models/discovery.mjs';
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
    if (mode === 'follow') return updateModelSettings('deep', { followMain: true }, report.saved);
  }
  const choice = await pickSelection(report.effective[role], io);
  return choice ? updateModelSettings(role, choice, report.saved) : cancelled();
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

// Session data lives only in this wizard. Keys identify an input slot, never
// its secret. Replacing a credential invalidates all matching lookups.
export function modelLists() {
  const entries = new Map();
  const id = ({ provider, credential, scope }) => [provider, credential, scope].join(':');
  return {
    get: target => entries.get(id(target)),
    matching(provider, credential) {
      const route = { provider, credential };
      const entry = this.get({ ...route, scope: 'account' }) ?? this.get({ ...route, scope: 'public' });
      return entry?.inventory;
    },
    invalidate(credential) {
      for (const [key, entry] of entries) if (entry.credential === credential) entries.delete(key);
    },
    async refresh(target, read) {
      const prior = this.get(target);
      try {
        const inventory = await read();
        const entry = { ...target, inventory };
        entries.set(id(target), entry);
        return entry;
      } catch (error) {
        entries.delete(id(target));
        if (!(error instanceof ModelDiscoveryError)) throw error;
        const entry = { ...target, error };
        if (error.temporary && target.provider !== 'chatgpt') entry.inventory = prior?.inventory;
        entries.set(id(target), entry);
        return entry;
      }
    },
  };
}

// One public inventory and one provider-ID map. A successful empty list,
// denied account or stale list cannot supply an automatic default.
export async function findGatewayDefault(lists, memory) {
  const target = { provider: 'gateway', credential: providers.gateway.key, scope: 'public' };
  const account = lists.get({ ...target, scope: 'account' });
  if (account?.error || (account && !account.inventory.models.length)) return;
  let entry = lists.get(target);
  if (!entry || entry.error?.temporary) entry = await lists.refresh(target, () => discoverModels('gateway'));
  if (entry.error || !entry.inventory.models.length) return;
  try {
    const match = await gatewayDefault(memory.defaultModel, entry.inventory);
    if (!match || (match.maxOutput && match.maxOutput < memory.maxCompletion)) return;
    if (account && !languageModels(account.inventory, 'memory').some(row => row.id === match.id)) return;
    return match.id;
  } catch {
    return;
  }
}

function backup(provider) {
  const { observedAt, providers } = catalog;
  return { provider, observedAt, source: 'Models.dev', models: providers[provider].map(describe) };
}

function customConnection(provider) {
  const base = providers[provider]?.base;
  return base && !publicBase(provider, privateInput(base));
}

function providerOptions() {
  return Object.entries(providers).map(([id, route]) => {
    const effect = customConnection(id) ? 'Custom endpoint · exact ID only'
      : id === 'chatgpt' ? 'sign in or renew and list plan models'
      : id === 'gateway' ? 'browse public models · key for use'
      : 'list account models with your API key';
    return [id, route.name + ' · ' + effect];
  });
}

async function menu(io, message, choices, initialValue) {
  return select({ ...io, message, initialValue, options: choices.map(([value, label]) => ({ value, label })) });
}

async function exactModel(io) {
  const value = await text({ ...io, message: 'Exact model ID', validate: value => value?.trim() ? undefined : 'Enter the exact model ID.' });
  return isCancel(value) ? null : { id: value.trim() };
}

async function search(io, inventory, memory, broader, current) {
  const rows = broader ? inventory.models : languageModels(inventory, memory ? 'memory' : 'chat');
  if (!rows.length) {
    io.output.write(inventory.models.length ? 'No models match these requirements. You can browse all listed models.\n'
      : inventory.scope === 'account' ? 'This account lists no models.\n' : 'This catalog lists no models.\n');
    return 'more';
  }
  if (broader) io.output.write('All models · some cannot chat, use tools or return structured responses.\n');
  if (rows.some(row => row.input != null || row.output != null))
    io.output.write('Base USD per million tokens (input / output). Rates may vary.\n');
  const options = rows.map(row => ({ value: row, label: row.name,
    hint: [row.id !== row.name ? row.id : '', row.details].filter(Boolean).join(' · ') }));
  // With a query, every result is a model. Clear the query for navigation.
  options.unshift({ value: 'more', label: 'More options · refresh, exact ID, all models or back' });
  const start = rows.find(row => row.id === current?.model) ?? rows[0];
  const result = await autocomplete({ ...io, message: (memory ? 'Choose a memory model' : 'Choose a model') + ' · type to search',
    initialValue: start, options, maxItems: 7,
    filter: (query, option) => !query || (option.value !== 'more' &&
      (option.label + ' ' + option.value.id).toLowerCase().includes(query.toLowerCase())),
  });
  return isCancel(result) ? null : result;
}

async function browse(io, provider, options, current) {
  const { lists, beforeList, memory, memoryList } = options;
  const route = providers[provider];
  if (!route || (memory ? memory.custom : customConnection(provider))) {
    io.output.write('Custom or separate endpoint. Use an exact model ID. Public discovery is disabled.\n');
    return exactModel(io);
  }
  const plan = provider === 'chatgpt';
  const credential = plan ? (memory ? 'Hindsight' : 'Eve') : memory?.credential ?? route.key;
  const target = { provider, credential, scope: provider === 'gateway' ? 'public' : 'account' };
  if (route.publicList && lists.get({ ...target, scope: 'account' })) target.scope = 'account';
  const say = line => io.output.write(line + '\n');
  const title = memory ? 'Choose a memory model' : 'Choose a model';
  if (plan) say('Listing can renew a login. Sign-in survives cancellation. Eve and Hindsight have separate grants.');
  let entry = lists.get(target);
  let action = entry && !entry.error ? 'search' : !memory && !entry ? 'refresh' : 'more';
  let inventory = entry?.inventory;
  for (;;) {
    if (action === 'refresh' || action === 'replace') {
      if (target.scope === 'account' && !plan) await beforeList?.(credential, action === 'replace');
      if (plan) lists.invalidate(credential);
      entry = await lists.refresh(target, async () => {
        if (plan && memory) return memoryList(io.signal);
        if (plan) {
          try { await login(); }
          catch (error) { throw new ModelDiscoveryError(error.message); }
          return accountProgress('Reading ChatGPT account models', signal => discoverModels(provider, { signal }), io.signal);
        }
        say('Reading ' + route.name + ' ' + target.scope + ' models…');
        return discoverModels(provider, { ...target, signal: io.signal });
      });
      inventory = entry.inventory;
      action = entry.error ? 'more' : 'search';
    }
    if (action === 'backup') {
      inventory = backup(provider);
      action = 'search';
    }
    if (action === 'search' || action === 'all') {
      const dated = entry?.error ? ' · dated ' + inventory.observedAt.slice(0, 10) : '';
      say(inventory.models.length + ' models from ' + inventory.source + dated + '. Access and inference unverified.');
      const row = await search(io, inventory, memory, action === 'all', current);
      if (row !== 'more') return row;
    }
    const { error } = entry ?? {};
    if (error) say(error.message);
    const list = plan ? memory ? 'Hindsight account models · may renew login' : 'Eve account models · sign in or renew'
      : target.scope === 'public' ? 'public models' : 'models with ' + credential;
    const choices = [
      ...(inventory?.models.length ? [['search', error ? 'Browse retained list · access unverified' : 'Search listed models'],
        ['all', 'Browse all models · some may be incompatible']] : []),
      ['refresh', (error ? 'Retry ' : entry ? 'Refresh ' : 'List ') + list],
      ['exact', 'Enter exact model ID'],
      ...(error?.temporary && !inventory && !plan ? [['backup', 'Browse dated public Models.dev list · access unverified']] : []),
      ...(route.publicList && target.scope === 'public' ? [['account', 'List account models with ' + credential]] : []),
      ...(beforeList && !plan && target.scope === 'account' ? [['replace', 'Replace key and list models']] : []),
      ['back', memory ? 'Back to memory' : 'Back to providers'],
    ];
    action = await menu(io, title, choices);
    if (isCancel(action)) return null;
    if (action === 'back') return 'back';
    if (action === 'exact') return exactModel(io);
    if (action === 'account') {
      target.scope = 'account';
      entry = lists.get(target);
      inventory = entry?.inventory;
      action = !entry ? 'refresh' : entry.error ? 'more' : 'search';
    }
  }
}

// Confirming the provider authorizes only its labeled effect. Exact entry
// stays offline, including on custom endpoints. See docs/model-controls.md.
export async function pickModelChoice(current, { input = process.stdin, output = process.stderr, signal,
  lists = modelLists(), beforeList, memory, memoryList } = {}) {
  const io = { input, output, signal };
  for (;;) {
    const choices = [...providerOptions(), ['exact', 'Enter exact model ID · no lookup']];
    if (current) choices.unshift(['keep', 'Keep ' + current.provider + ' / ' + current.model]);
    let provider = memory?.route ?? (current ? await menu(io, 'Provider connection', choices)
      : await chooseProvider(beforeList ? 'Choose a model provider' : 'Provider connection', choices, io));
    if (isCancel(provider)) return null;
    if (provider === 'keep') return { choice: current };
    let row;
    if (provider === 'exact') {
      provider = await menu(io, 'Provider for exact ID', [
        ...Object.entries(providers).map(([id, route]) => [id, route.name + (route.key ? ' · ' + route.key : ' · plan')]),
        ['back', 'Back to providers'],
      ], current?.provider);
      if (isCancel(provider)) return null;
      if (provider === 'back') continue;
      row = await exactModel(io);
    } else {
      row = await browse(io, provider, { lists, beforeList, memory, memoryList }, current);
    }
    if (!row || (row === 'back' && memory)) return null;
    if (row === 'back') continue;
    const model = row.id;
    const choice = current?.provider === provider && current.model === model ? current : {
      provider, model, reasoning: 'provider-default',
    };
    return { choice: memory ? choice : await withListedCapacity(choice, row.contextWindow), metadata: row };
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
