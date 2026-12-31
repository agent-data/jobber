import { choiceList } from './choice-list.mjs';
import { prose } from './setup-prompts.mjs';
import { withListedCapacity } from './model-readiness.mjs';
import { serverURL, connectionIdentity, connections, providers, memoryProviders, eveDefault } from '../models/native.mjs';
import { autocomplete, isCancel, select, text } from '@clack/prompts';
import { accountProgress, login } from './chatgpt-login.mjs';
import { ModelDiscoveryError, datedCatalog, discoverModels, gatewayDefault, languageModels, modelLimit, privateEndpoint } from '../models/discovery.mjs';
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
  const id = ({ provider, credential, scope }) => {
    const route = connections[provider];
    return JSON.stringify([provider, route?.optionalKey ? serverURL(route, credential) : connectionIdentity(provider), credential, scope]);
  };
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
  if (!route || (memory.custom && !route.optionalKey) || route.catalog === 'manual' || route.catalog === 'chatgpt') return {};
  const target = listTarget(lists, route, memory);
  let entry = lists.get(target);
  if (!entry && !memory.cachedOnly && !privateEndpoint(route))
    entry = await lists.refresh(target, () => discoverModels(route.id, { ...target, signal }));
  if (entry?.error) return { error: entry.error };
  return entry ?? {};
}

// Gateway annotates the same catalog for authenticated requests. Reuse the
// selected complete list, then resolve Hindsight's ID in the provider map.
export async function findGatewayDefault(lists, memory, report = () => {}) {
  if (memory.custom) return void report('Use an exact memory model for a custom connection.');
  const target = listTarget(lists, providers.gateway, memory);
  const account = target.scope === 'account';
  let entry = lists.get(target);
  if (!entry || (!account && entry.error?.temporary))
    entry = await lists.refresh(target, () => discoverModels('gateway', target));
  if (entry.error) return void report(account ? 'Gateway could not check your account. Try again or choose a model.'
    : 'The public Gateway catalog is unavailable. Try again or choose a model.');
  if (!entry.inventory.models.length) return void report(account ? 'Your Gateway account listed no models.'
    : 'The public Gateway catalog returned no models.');
  try {
    const match = await gatewayDefault(memory.defaultModel, entry.inventory, undefined, memory);
    if (!match) return void report('No unique, compatible Gateway model matched the Hindsight default.');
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
  if (route.optionalKey) return 'Choose server access';
  if (!route.key && !route.helper) return 'Continue with ' + route.access;
  if (id === 'chatgpt') return 'Sign in and list models';
  return id === 'gateway' ? 'List public models' : 'Continue to API access';
}

async function exactModel(io) {
  io.output.write('\nModel access and compatibility remain unverified.\n\n');
  const value = await text({ ...io, message: 'Exact model ID', validate: value => value?.trim() ? undefined : 'Enter the exact model ID.' });
  return isCancel(value) ? null : { id: value.trim() };
}

async function search(io, inventory, { memory, suggested, role }, broader, current) {
  if (inventory.provider === 'ollama' && inventory.models.some(row => row.cloud))
    prose('Cloud models run remotely and lack structured output. Browse all models to see them.', io.output);
  const rows = broader ? inventory.models : languageModels(inventory, role, memory);
  if (memory && suggested && !broader) {
    const index = rows.findIndex(row => row.id === suggested);
    if (index > 0) rows.unshift(...rows.splice(index, 1));
  }
  if (!rows.length) {
    if (!inventory.models.length && connections[inventory.provider]?.optionalKey) {
      io.output.write('No models found on this server.\n');
      io.output.write(inventory.provider === 'ollama'
        ? 'Add a downloadable model with tools using ollama pull, then refresh. Cloud choices run remotely.\nhttps://ollama.com/search?c=tools\n'
        : 'Add a model with your server’s own tools, then refresh.\n');
      return 'more';
    }
    io.output.write(inventory.models.length ? 'No models match these requirements. You can browse all listed models.\n'
      : inventory.scope === 'account' ? 'This account lists no models.\n' : 'This catalog lists no models.\n');
    return 'more';
  }
  if (broader) prose('All models · some cannot chat, use tools or return structured responses.', io.output);
  if (rows.some(row => row.input != null || row.output != null))
    prose('Base USD per million tokens (input / output). Rates may vary.', io.output);
  // Only public Eve factories supply a recommendation. A base slug is
  // different from a priority ID. See docs/model-controls.md.
  const provider = inventory.provider;
  const saved = memory?.model ?? (current?.provider === provider ? current.model : undefined);
  const retained = rows.find(row => row.id === saved);
  const preferred = !memory && !retained ? eveDefault(provider) : undefined;
  const start = retained ?? rows.find(row => row.id === preferred);
  const options = rows.map(row => {
    const suffix = row.id === preferred ? ' (Eve default)' : memory && row.id === suggested ? ' (chat model)' : '';
    const limit = broader && modelLimit(provider, row, role, memory);
    const label = row.name + suffix + (limit ? ' · ' + limit : '');
    return [row, label, [row.id !== row.name ? row.id : '', row.details].filter(Boolean).join(' · ')];
  });
  const result = await choiceList(memory ? 'Memory model' : 'Chat model', options, {
    ...io, focus: start, filter: ([row], query) => (row.name + ' ' + row.id).toLowerCase().includes(query),
    actions: [['exact', 'Enter a model ID'], ...(!broader ? [['all', 'Browse all models']] : []), ['more', 'More options'], ['back', memory ? 'Back to memory' : 'Back to providers']],
  });
  return isCancel(result) ? null : result === 'exact' ? exactModel(io) : result;
}

async function browse(io, provider, options, current) {
  const { lists, beforeList, prepareAccess, memoryList } = options;
  // A local edit can switch to a separate memory credential. Keep the
  // reviewed input intact until the caller accepts a selected model.
  const memory = options.memory && { ...options.memory };
  const undo = [];
  function back() {
    for (const restore of undo.reverse()) restore();
    return 'back';
  }
  const route = connections[provider];
  const server = route?.optionalKey && route.base;
  async function prepare(operation) {
    const access = await operation;
    if (typeof access === 'function') undo.push(access);
    else return access;
  }
  if (route && prepareAccess && (!memory?.custom || server)) {
    const access = await prepare(prepareAccess(route, { memory, lists, edit: false }));
    if (access === 'back') return 'back';
    if (access === 'exact') return exactModel(io);
  }
  if (!route || memory?.custom && !server || customConnection(provider)) {
    prose('Custom or separate endpoint. Use an exact model ID. Public discovery is disabled.', io.output);
    return exactModel(io);
  }
  const plan = provider === 'chatgpt';
  const manual = route.catalog === 'manual';
  let target = listTarget(lists, route, memory);
  let { credential } = target;
  const say = line => io.output.write(line + '\n');
  const title = memory ? 'Memory model' : 'Chat model';
  if (plan) say('\nSign-in can renew your session and survives cancellation.');
  let entry = lists.get(target);
  const explicit = (memory && plan) || server;
  if (server) {
    const origin = URL.parse(serverURL(route, credential))?.origin;
    if (origin) say('\nServer  ' + origin);
    if (!prepareAccess) say('Set or change the server address and key with npm run setup.');
    if (!origin) return back();
  }
  let action = entry ? entry.error ? 'more' : 'search' : explicit ? 'more' : 'refresh';
  let inventory = entry?.inventory;
  if (manual) {
    if (!prepareAccess && credential && !route.optionalKey) await prepare(beforeList?.(credential, false));
    inventory = datedCatalog(provider);
    say('\nThis connection has no verified live model list.');
    action = inventory ? 'search' : 'more';
  }
  for (;;) {
    if (action === 'refresh' || action === 'replace') {
      if (target.scope === 'account' && credential && !route.optionalKey && !plan &&
          (!prepareAccess || action === 'replace' || provider === 'gateway'))
        await prepare(beforeList?.(credential, action === 'replace'));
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
          say('');
          return accountProgress('Reading ChatGPT account models', signal => discoverModels(provider, { signal }), io.signal);
        }
        say('\nReading ' + route.name + ' ' + target.scope + ' models…');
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
      prose((inventory.scope === 'account' ? 'Account' : 'Public catalog') + ' · ' + inventory.models.length + ' models from ' + inventory.source + dated + '.\nAccess and inference unverified.', io.output);
      const row = await search(io, inventory, options, action === 'all', current);
      if (row === 'all') { action = row; continue; }
      if (row !== 'more') return row === 'back' ? back() : row;
    }
    const { error } = entry ?? {};
    if (error) {
      say(error.message);
      if (server && error.temporary) say(route.start ?? 'Start your server or check the address, then retry.');
    }
    const list = plan ? memory ? 'Hindsight account models · may renew login' : lists.signedIn ? 'ChatGPT model list' : 'ChatGPT sign-in and model list'
      : target.scope === 'public' ? 'public models' : route.optionalKey ? 'models on this server'
      : credential ? 'models with ' + credential : 'models with ' + route.access;
    const choices = [
      ...(inventory?.models.length ? [['search', error ? 'Browse retained list · access unverified' : 'Search listed models'],
        ['all', 'Browse all models · some may be incompatible']] : []),
      ...(!manual ? [['refresh', (error ? 'Retry ' : entry ? 'Refresh ' : 'List ') + list]] : []),
      ...(plan && !memory && !lists.signedIn ? [] : [['exact', 'Enter a model ID']]),
      ...(server && prepareAccess ? [['edit', 'Edit server address or key']] : []),
      ...(error?.temporary && !inventory && route.snapshot && (provider !== 'gateway' || target.scope === 'public') ? [['backup', 'Browse dated public Models.dev list · access unverified']] : []),
      ...(route.publicList && target.scope === 'public' ? [['account', 'List account models with ' + credential]] : []),
      ...(beforeList && credential && !route.optionalKey && !manual && !plan && target.scope === 'account' ? [['replace', 'Replace key and list models']] : []),
      ['back', memory ? 'Back to memory' : 'Back to providers'],
    ];
    action = await choiceList(title, choices, io);
    if (isCancel(action)) return null;
    if (action === 'back') return back();
    if (action === 'edit') {
      await prepare(prepareAccess(route, { memory, lists, edit: true }));
      target = listTarget(lists, route, memory);
      credential = target.credential;
      entry = lists.get(target);
      inventory = entry?.inventory;
      action = entry && !entry.error ? 'search' : 'more';
    }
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
  output.write('\n');
  if (metadata?.contextWindow) output.write(`Provider-listed context window: ${metadata.contextWindow} tokens.\n`);
  if (metadata?.effort) prose(`Provider-listed effort: ${metadata.effort.join(', ')}. Eve's portable settings and mapping remain separate.`, output);
  else prose('This listing does not establish supported reasoning settings. Eve and the provider validate the selected setting at runtime.', output);
  output.write('A model listing cannot verify compatibility.\n\n');
  let speed;
  if (provider === 'gateway' && (metadata?.priority || current.speed)) {
    speed = await select({ ...io, message: 'Gateway speed', initialValue: current.speed ?? 'standard',
      options: [{ value: 'standard', label: 'Standard' },
        { value: 'fast', label: 'Fast (request priority, may cost more)' }] });
    if (isCancel(speed)) return null;
  }
  if (provider === 'chatgpt' && model.trim().endsWith('-fast')) prose('Eve requests priority for this ChatGPT ID. Plan usage can differ.', output);
  const reasoning = await autocomplete({ ...io, message: 'Reasoning (Eve setting)',
    initialValue: current.reasoning,
    options: reasoningLevels.map(value => ({ value, label: value,
      hint: value === 'provider-default' ? 'Use the provider default' : metadata?.effort ? (metadata.effort.includes(value) ? 'listed by provider' : 'not listed by provider') : 'provider support unverified' })),
  });
  if (isCancel(reasoning)) return null;
  return { ...current, reasoning, ...(speed ? { speed } : {}) };
}
