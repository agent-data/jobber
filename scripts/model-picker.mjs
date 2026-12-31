import { choiceList } from './choice-list.mjs';
import { withListedCapacity } from './model-readiness.mjs';
import { connectionIdentity, connections, providers, memoryProviders, eveDefault } from '../models/native.mjs';
import { autocomplete, isCancel, select, text } from '@clack/prompts';
import { accountProgress, login } from './chatgpt-login.mjs';
import { ModelDiscoveryError, datedCatalog, discoverModels, gatewayDefault, languageModels, privateEndpoint } from '../models/discovery.mjs';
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
  const choice = await pickSelection(report.effective[role], {
    ...io, role: role === 'deep' ? 'deep' : report.quickSource === 'main' ? 'main' : 'chat',
  });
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
  const id = ({ provider, credential, scope }) => JSON.stringify([connectionIdentity(provider), credential, scope]);
  return {
    signedIn: false,
    get: target => entries.get(id(target)),
    matching(provider, credential) {
      const route = { provider, credential };
      const entry = this.get({ ...route, scope: 'account' }) ?? this.get({ ...route, scope: 'public' });
      return entry?.error ? undefined : entry?.inventory;
    },
    invalidate(credential) {
      for (const [key, entry] of entries) if (entry.credential === credential) entries.delete(key);
    },
    async refresh(target, read) {
      const key = id(target);
      const prior = entries.get(key);
      try {
        const inventory = await read();
        const entry = { ...target, inventory };
        entries.set(key, entry);
        return entry;
      } catch (error) {
        entries.delete(key);
        if (!(error instanceof ModelDiscoveryError)) throw error;
        const entry = { ...target, error };
        if (error.temporary && target.provider !== 'chatgpt') entry.inventory = prior?.inventory;
        entries.set(key, entry);
        return entry;
      }
    },
  };
}

function listTarget(lists, route, memory) {
  const provider = route.id;
  const credential = route.catalog === 'chatgpt' ? memory ? 'Hindsight' : 'Eve' : memory?.credential ?? route.key;
  const target = { provider, credential, scope: 'account' };
  if (provider === 'gateway' && !lists.get(target)) target.scope = 'public';
  return target;
}

// A matching complete live response can answer a default check. Prior
// responses after an outage are reserved for explicit browsing. Never
// trigger a plan login or contact a private address during a default check.
export async function memoryInventory(lists, memory, signal) {
  const route = connections[memory.route];
  if (!route || memory.custom || route.catalog === 'manual' || route.catalog === 'chatgpt') return {};
  const target = listTarget(lists, route, memory);
  let entry = lists.get(target);
  if (!entry && !memory.cachedOnly && !privateEndpoint(route))
    entry = await lists.refresh(target, () => discoverModels(route.id, { ...target, signal }));
  if (entry?.error) return { error: entry.error };
  return entry ?? {};
}

// One public inventory and one provider-ID map. A successful empty list,
// denied account or stale list cannot supply an automatic default.
export async function findGatewayDefault(lists, memory, report = () => {}) {
  const target = { provider: 'gateway', credential: providers.gateway.key, scope: 'public' };
  const account = lists.get({ ...target, scope: 'account' });
  if (account?.error) return void report('Gateway could not check your account. Try again or choose a model.');
  if (account && !account.inventory.models.length) return void report('Your Gateway account listed no models.');
  let entry = lists.get(target);
  if (!entry || entry.error?.temporary) entry = await lists.refresh(target, () => discoverModels('gateway'));
  if (entry.error) return void report('The public Gateway catalog is unavailable. Try again or choose a model.');
  if (!entry.inventory.models.length) return void report('The public Gateway catalog returned no models.');
  try {
    const match = await gatewayDefault(memory.defaultModel, entry.inventory);
    if (!match || (match.maxOutput && match.maxOutput < memory.maxCompletion))
      return void report('No unique, compatible Gateway model matched the Hindsight default.');
    if (account && !languageModels(account.inventory, 'memory').some(row => row.id === match.id))
      return void report('Your Gateway account did not list the Hindsight default.');
    return match.id;
  } catch {
    report('The Gateway model mapping is unavailable. Try again or choose a model.');
  }
}

function customConnection(provider) {
  const route = connections[provider];
  return route && !route.optionalKey && privateEndpoint(route);
}

// Search the displayed name and approved aliases only. The marked row
// carries the exact connection to the next step. See docs/model-controls.md.
export function pickProvider({ memory = false, current, ...io } = {}) {
  const routes = memory ? memoryProviders : providers;
  const choices = Object.entries(routes)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en') || a.access.localeCompare(b.access, 'en'))
    .map(([id, route]) => {
      const access = route.catalog === 'chatgpt' ? memory ? 'separate sign-in and plan permission' : 'sign in' : route.access;
      const custom = customConnection(route.id) ? ' · custom endpoint' : '';
      return [id, route.name + ' (' + access + ')' + custom];
    });
  if (!memory && current) choices.unshift(['keep', 'Keep ' + current.provider + ' / ' + current.model]);
  if (memory && current && !Object.hasOwn(routes, current)) choices.push([current, current + ' (configured)']);
  const filter = ([id, label], query) => {
    const terms = [label, ...(routes[id]?.aliases ?? [])].join(' ').toLowerCase();
    return query.split(/\s+/).every(word => terms.includes(word));
  };
  return choiceList(memory ? 'Provider for memory generation' : 'Model provider', choices, {
    ...io, filter, empty: 'No matching providers.',
    actions: memory ? [['other', 'Enter another Hindsight provider name'], ['back', 'Back to memory services']] : [],
    confirm: memory ? undefined : providerAction,
  });
}

function providerAction(id) {
  if (id === 'keep') return 'Keep current model';
  if (customConnection(id)) return 'Enter model ID';
  const route = connections[id];
  if (route.optionalKey) return route.url ? 'List server models' : 'Choose server access';
  if (!route.key && !route.helper) return 'Continue with ' + route.access;
  if (id === 'chatgpt') return 'Sign in and list models';
  return id === 'gateway' ? 'List public models' : 'Continue to API access';
}

async function exactModel(io) {
  io.output.write('Model access and compatibility remain unverified.\n');
  const value = await text({ ...io, message: 'Exact model ID', validate: value => value?.trim() ? undefined : 'Enter the exact model ID.' });
  return isCancel(value) ? null : { id: value.trim() };
}

async function search(io, inventory, memory, broader, current, suggested, role) {
  const rows = broader ? inventory.models : languageModels(inventory, role, memory);
  if (memory && suggested && !broader) {
    const index = rows.findIndex(row => row.id === suggested);
    if (index > 0) rows.unshift(...rows.splice(index, 1));
  }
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
  const saved = memory?.model ?? (current?.provider === provider ? current.model : undefined);
  const retained = rows.find(row => row.id === saved);
  const preferred = !memory && !retained ? eveDefault(provider) : undefined;
  const start = retained ?? rows.find(row => row.id === preferred);
  const options = rows.map(row => [row, row.name + (row.id === preferred ? ' (Eve default)' : memory && row.id === suggested ? ' (chat model)' : ''),
    [row.id !== row.name ? row.id : '', row.details].filter(Boolean).join(' · ')]);
  const result = await choiceList(memory ? 'Memory model' : 'Chat model', options, {
    ...io, focus: start, filter: ([row], query) => (row.name + ' ' + row.id).toLowerCase().includes(query),
    actions: [['exact', 'Enter a model ID'], ...(!broader ? [['all', 'Browse all models']] : []), ['more', 'More options'], ['back', memory ? 'Back to memory' : 'Back to providers']],
  });
  return isCancel(result) ? null : result === 'exact' ? exactModel(io) : result;
}

async function browse(io, provider, options, current) {
  const { lists, beforeList, prepareAccess, memory, memoryList } = options;
  const route = connections[provider];
  if (route && prepareAccess && !memory?.custom) {
    const access = await prepareAccess(route, { memory, lists });
    if (access === 'back') return 'back';
    if (access === 'exact') return exactModel(io);
  }
  if (!route || memory?.custom || customConnection(provider)) {
    io.output.write('Custom or separate endpoint. Use an exact model ID. Public discovery is disabled.\n');
    return exactModel(io);
  }
  const plan = provider === 'chatgpt';
  const manual = route.catalog === 'manual';
  const target = listTarget(lists, route, memory);
  const { credential } = target;
  const say = line => io.output.write(line + '\n');
  const title = memory ? 'Memory model' : 'Chat model';
  if (plan) say('Sign-in can renew your session and survives cancellation.');
  let entry = lists.get(target);
  const explicit = (memory && plan) || provider === 'custom';
  let action = entry ? entry.error ? 'more' : 'search' : explicit ? 'more' : 'refresh';
  let inventory = entry?.inventory;
  if (manual) {
    if (!prepareAccess && credential && !route.optionalKey) await beforeList?.(credential, false);
    inventory = datedCatalog(provider);
    say('This connection has no verified live model list.');
    action = inventory ? 'search' : 'more';
  }
  for (;;) {
    if (action === 'refresh' || action === 'replace') {
      if (target.scope === 'account' && credential && !route.optionalKey && !plan &&
          (!prepareAccess || action === 'replace' || provider === 'gateway'))
        await beforeList?.(credential, action === 'replace');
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
      inventory = datedCatalog(provider);
      action = 'search';
    }
    if (action === 'search' || action === 'all') {
      const dated = entry?.error || manual ? ' · dated ' + inventory.observedAt.slice(0, 10) : '';
      say((inventory.scope === 'account' ? 'Account' : 'Public catalog') + ' · ' + inventory.models.length + ' models from ' + inventory.source + dated + '. Access and inference unverified.');
      const row = await search(io, inventory, memory, action === 'all', current, options.suggested, options.role);
      if (row === 'all') { action = row; continue; }
      if (row !== 'more') return row;
    }
    const { error } = entry ?? {};
    if (error) say(error.message);
    const list = plan ? memory ? 'Hindsight account models · may renew login' : lists.signedIn ? 'ChatGPT model list' : 'ChatGPT sign-in and model list'
      : target.scope === 'public' ? 'public models' : route.optionalKey ? 'models on this server'
      : credential ? 'models with ' + credential : 'models with ' + route.access;
    const choices = [
      ...(inventory?.models.length ? [['search', error ? 'Browse retained list · access unverified' : 'Search listed models'],
        ['all', 'Browse all models · some may be incompatible']] : []),
      ...(!manual ? [['refresh', (error ? 'Retry ' : entry ? 'Refresh ' : 'List ') + list]] : []),
      ...(plan && !memory && !lists.signedIn ? [] : [['exact', 'Enter a model ID']]),
      ...(error?.temporary && !inventory && route.snapshot ? [['backup', 'Browse dated public Models.dev list · access unverified']] : []),
      ...(route.publicList && target.scope === 'public' ? [['account', 'List account models with ' + credential]] : []),
      ...(beforeList && credential && !route.optionalKey && !manual && !plan && target.scope === 'account' ? [['replace', 'Replace key and list models']] : []),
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
  lists = modelLists(), beforeList, prepareAccess, memory, memoryList, suggested, role = memory ? 'memory' : 'main' } = {}) {
  const io = { input, output, signal };
  for (;;) {
    const provider = memory?.route ?? await pickProvider({ ...io, current });
    if (isCancel(provider)) return null;
    if (provider === 'keep') return { choice: current };
    let row;
    try { row = await browse(io, provider, { lists, beforeList, prepareAccess, memory, memoryList, suggested, role }, current); }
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
