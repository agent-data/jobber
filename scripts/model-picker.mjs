import { choiceList } from './choice-list.mjs';
import { openai, chatgpt } from 'eve/models/openai';
import { anthropic } from 'eve/models/anthropic';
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

export { choiceList as chooseProvider };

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
    signedIn: false,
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
export async function findGatewayDefault(lists, memory, report = () => {}) {
  function explain(message) { report(message); }
  const target = { provider: 'gateway', credential: providers.gateway.key, scope: 'public' };
  const account = lists.get({ ...target, scope: 'account' });
  if (account?.error) return explain('Gateway could not check your account. Try again or choose a model.');
  if (account && !account.inventory.models.length) return explain('Your Gateway account listed no models.');
  let entry = lists.get(target);
  if (!entry || entry.error?.temporary) entry = await lists.refresh(target, () => discoverModels('gateway'));
  if (entry.error) return explain('The public Gateway catalog is unavailable. Try again or choose a model.');
  if (!entry.inventory.models.length) return explain('The public Gateway catalog returned no models.');
  try {
    const match = await gatewayDefault(memory.defaultModel, entry.inventory);
    if (!match || (match.maxOutput && match.maxOutput < memory.maxCompletion))
      return explain('No unique, compatible Gateway model matched the Hindsight default.');
    if (account && !languageModels(account.inventory, 'memory').some(row => row.id === match.id))
      return explain('Your Gateway account did not list the Hindsight default.');
    return match.id;
  } catch {
    explain('The Gateway model mapping is unavailable. Try again or choose a model.');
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
  return Object.entries(providers).map(([id, route]) => [id, route.name +
    (customConnection(id) ? ' (custom endpoint)' : id === 'chatgpt' ? ' (sign in)' :
      route.publicList && id === 'gateway' ? ' (public catalog)' : ' (API key)')]);
}

function providerAction(id) {
  if (id === 'keep') return 'Keep current model';
  if (customConnection(id)) return 'Enter model ID';
  if (id === 'chatgpt') return 'Sign in and list models';
  return id === 'gateway' ? 'List public models' : 'Continue to API access';
}

async function exactModel(io) {
  io.output.write('Model access and compatibility remain unverified.\n');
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
  // Only public Eve factories supply a recommendation. A base slug is
  // different from a priority ID. See docs/model-controls.md.
  const provider = inventory.provider;
  const factory = { openai, chatgpt, anthropic }[provider];
  const saved = memory?.model ?? (current?.provider === provider ? current.model : undefined);
  const retained = rows.find(row => row.id === saved);
  const preferred = !memory && !retained && factory ? factory().modelId : undefined;
  const start = retained ?? rows.find(row => row.id === preferred);
  const options = rows.map(row => [row, row.name + (row.id === preferred ? ' (Eve default)' : ''),
    [row.id !== row.name ? row.id : '', row.details].filter(Boolean).join(' · ')]);
  const result = await choiceList(memory ? 'Memory model' : 'Chat model', options, {
    ...io, focus: start, filter: ([row], query) => (row.name + ' ' + row.id).toLowerCase().includes(query),
    actions: [['exact', 'Enter a model ID'], ['more', 'More options'], ['back', memory ? 'Back to memory' : 'Back to providers']],
  });
  return isCancel(result) ? null : result === 'exact' ? exactModel(io) : result;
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
  const title = memory ? 'Memory model' : 'Chat model';
  if (plan) say('Sign-in can renew your session and survives cancellation.');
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
          if (!lists.signedIn) {
            try { await login(); }
            catch (error) {
              if (error.name === 'AbortError') throw error;
              throw new ModelDiscoveryError(error.message);
            }
            lists.signedIn = true;
            say('✓ Signed in to ChatGPT for Jobber.');
          }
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
      say((inventory.scope === 'account' ? 'Account' : 'Public catalog') + ' · ' + inventory.models.length + ' models from ' + inventory.source + dated + '. Access and inference unverified.');
      const row = await search(io, inventory, memory, action === 'all', current);
      if (row !== 'more') return row;
    }
    const { error } = entry ?? {};
    if (error) say(error.message);
    const list = plan ? memory ? 'Hindsight account models · may renew login' : lists.signedIn ? 'ChatGPT model list' : 'ChatGPT sign-in and model list'
      : target.scope === 'public' ? 'public models' : 'models with ' + credential;
    const choices = [
      ...(inventory?.models.length ? [['search', error ? 'Browse retained list · access unverified' : 'Search listed models'],
        ['all', 'Browse all models · some may be incompatible']] : []),
      ['refresh', (error ? 'Retry ' : entry ? 'Refresh ' : 'List ') + list],
      ...(plan && !memory && !lists.signedIn ? [] : [['exact', 'Enter a model ID']]),
      ...(error?.temporary && !inventory && !plan ? [['backup', 'Browse dated public Models.dev list · access unverified']] : []),
      ...(route.publicList && target.scope === 'public' ? [['account', 'List account models with ' + credential]] : []),
      ...(beforeList && !plan && target.scope === 'account' ? [['replace', 'Replace key and list models']] : []),
      ['back', memory ? 'Back to memory' : 'Back to providers'],
    ];
    action = await choiceList(title, choices, io);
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
    const choices = providerOptions();
    if (current) choices.unshift(['keep', 'Keep ' + current.provider + ' / ' + current.model]);
    const provider = memory?.route ?? await choiceList('Model provider', choices, { ...io, confirm: providerAction });
    if (isCancel(provider)) return null;
    if (provider === 'keep') return { choice: current };
    let row;
    try { row = await browse(io, provider, { lists, beforeList, memory, memoryList }, current); }
    catch (error) {
      if (error.name === 'AbortError') return null;
      throw error;
    }
    if (!row) return null;
    if (row === 'back' && memory) return { back: true };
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
