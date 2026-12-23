import { prepareTelegram } from './telegram-setup.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { modelSettingsReport, validateModelSettings } from '../models/settings.mjs';
import { publicBase } from '../models/direct-endpoints.mjs';
import { modelOptions, selection } from './models.mjs';
import { privateInputs as readPrivateInputs, providerKeys, requirePrivateHome } from './setup-credentials.mjs';
import { home, readSettingsFile, settings, setupCandidate, setup } from './settings.mjs';
import { servicePlan, prepareEnvironment } from './setup-services.mjs';
import { memorySetup } from './managed-memory.mjs';
import { startPrepared } from './setup-start.mjs';
import { inspectLinqSetup, prepareLinqSetup } from './linq-setup.mjs';
import { linqInputs } from './linq-settings.mjs';
import { connectionReview, connectionChanges } from './connections.mjs';

// https://nodejs.org/api/util.html#utilparseargsconfig
const repeated = { type: 'string', multiple: true };
const string = { type: 'string' };
const flag = { type: 'boolean' };
const setupOptions = { ...modelOptions, json: flag, channel: repeated, remove: repeated, repair: repeated,
  pair: string, 'telegram-poll': repeated, 'telegram-webhook': repeated, 'remove-destination': repeated, credential: string, stdin: flag, replace: flag,
  memory: string, 'memory-url': string, 'memory-provider': string, timezone: string, apply: flag, install: flag, start: flag,
  'accept-endpoints': flag };

function inspect(options, privateInputs) {
  const saved = readSettingsFile();
  const proposed = connectionChanges(saved, options);
  const { connections } = proposed;
  const channel = connections.length === 1 ? connections[0].channel : undefined;
  const overview = connectionReview(proposed);
  const missing = [];
  const current = saved.models?.main;
  const main = options.provider || options.model ? options.provider && options.model && selection(options, current) : current;
  if (!main) {
    if (!options.provider) missing.push('provider');
    if (!options.model) missing.push('model');
  }
  if (!connections.length && !saved.connections && !options.remove) missing.push('channel');
  const path = join(home, 'runtime.json');
  const runtime = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).state : 'stopped';
  const removing = [...(options.remove ?? []), ...(options['remove-destination'] ?? [])];
  const result = { ...overview, removing, repairing: options.repair ?? [], status: 'needs-input',
    channel, runtime, missing, next: 'Choose --provider, --model and --channel.' };
  if (!main) {
    const key = providerKeys[options.provider];
    if (typeof key === 'string') {
      result.credentials = { [key]: privateInputs.source(key) };
      if (!process.env[key]?.trim()) missing.push(key);
    }
    return result;
  }
  const candidate = setupCandidate(saved, main, options);
  const { effective: models, quickIssue } = modelSettingsReport(validateModelSettings(candidate));
  const { values, sources, generationEndpoints } = settings(candidate);
  const address = new URL(values.hindsight.url);
  if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash)
    throw new Error('Use an HTTP or HTTPS Hindsight API URL without credentials, query or fragment. Supply HINDSIGHT_API_KEY privately.');
  for (const [option, path, actual] of [
    ['memory', 'hindsight.mode', values.hindsight.mode], ['memory-url', 'hindsight.url', values.hindsight.url],
    ['memory-provider', 'hindsight.provider', values.hindsight.provider], ['timezone', 'scheduling.timezone', values.scheduling.timezone],
  ]) if (options[option] && options[option] !== actual)
    throw new Error(`${sources[path]} overrides --${option}. Update that setting before changing it here.`);
  const services = servicePlan(values.hindsight);
  const memory = { mode: values.hindsight.mode, origin: address.origin };
  const provider = values.hindsight.provider ?? main.provider;
  if (services.managed && provider === 'gateway') {
    missing.push('memory-provider');
    memory.message = 'Gateway requires a separate --memory-provider or --memory external.';
  } else if (!services.managed || services.hindsightInstalled)
    Object.assign(memory, memorySetup(values.hindsight, main));
  else memory.message = `Hindsight will select its installed default for ${provider}. Review the model before starting.`;
  const notices = [...overview.notices,
    'Jobber runs Eve and local PostgreSQL for schedules. ' + (services.managed ? 'Hindsight runs locally with CPU retrieval.' : 'You run the external Hindsight API.'),
    services.managed ? 'First startup may download PostgreSQL and model weights. Local memory requires disk space and RAM.' : 'First startup may download PostgreSQL.',
    'Starting resumes background work. Model, memory, search and messaging providers can charge for usage. Setup sends no test messages or searches.',
  ];
  if (connections.some(item => item.channel === 'telegram'))
    notices.push('Applying Telegram setup checks bot identity and webhook settings. Use polling only with a dedicated bot. Telegram cannot rule out another poller. Starting can interrupt it. Groups keep native mentions, commands and replies.');
  const selected = new Set([...(options.channel ?? []), ...(options.repair ?? [])].map(id => id === 'imessage' ? 'linq' : id));
  const phones = connections.filter(entry => entry.channel === 'linq').map(({ id }) => {
    const phone = { id, preparing: selected.has(id), ...inspectLinqSetup(id) };
    if (phone.missing.length) overview.connections.find(entry => entry.id === id).next =
      'Enter ' + phone.missing.join(', ') + ' privately and repeat setup with --repair ' + id + '.';
    return phone;
  });
  const enrollment = phones.find(item => item.id === 'linq');
  const preparingPhone = phones.some(item => item.preparing);
  if (preparingPhone) notices.push('Setup checks assigned lines and direct chat participants. Starting registers a message and reaction listener per line unless you manage its webhook. Shared lines need an eligible contact and an inbound text first.');

  const keys = new Set([providerKeys[main.provider], 'AGENT_DATA_API_KEY']);
  if (process.env.HINDSIGHT_API_KEY) keys.add('HINDSIGHT_API_KEY');
  if (memory.credential) keys.add(memory.credential);
  for (const model of [models.quick, models.deep]) if (model) keys.add(providerKeys[model.provider]);
  const required = [...keys];
  for (const item of overview.connections) if (item.channel === 'telegram')
    for (const key of item.credentials) keys.add(key);
  for (const { id } of phones) {
    for (const name of Object.values(linqInputs(id))) keys.add(name);
  }
  if (keys.has(undefined)) throw new Error('Choose OpenAI, Anthropic or Gateway. ChatGPT login only works in development.');
  for (const key of required) if (!process.env[key]?.trim()) missing.push(key);
  const credentials = Object.fromEntries([...keys].map(name => [name, privateInputs.source(name)]));
  const endpoints = [];
  if (process.env.AGENT_DATA_BASE_URL) endpoints.push('AGENT_DATA_BASE_URL');
  for (const direct of ['openai', 'anthropic']) {
    const name = direct.toUpperCase() + '_BASE_URL';
    if (keys.has(providerKeys[direct]) && !publicBase(direct, process.env[name])) endpoints.push(name);
  }
  for (const name of generationEndpoints) if (!endpoints.includes(name)) endpoints.push(name);
  if (!services.managed && process.env.HINDSIGHT_API_KEY) endpoints.push('HINDSIGHT_API_URL');
  if (services.managed && process.env.HINDSIGHT_API_LLM_API_KEY && saved.hindsight?.provider && provider !== saved.hindsight.provider)
    endpoints.push('the new Hindsight provider');
  if (endpoints.length) notices.push('Check the custom destinations before using your keys with ' + endpoints.join(', ') + '.');
  if (memory.missing?.length) missing.push(...memory.missing);
  if (!missing.length) result.status = services.issue ? 'blocked' : 'review';
  const firstKey = missing.find(name => Object.hasOwn(credentials, name));
  const next = services.issue ?? (missing.includes('memory-provider') ? memory.message
    : firstKey ? `In your own terminal, run npm run setup -- --credential ${firstKey}. Then review setup again.`
    : memory.missing?.length ? memory.message
    : missing.length ? 'Supply the missing inputs and review again.' : 'Review these choices before repeating with --apply.');
  return { ...result, models, quickIssue, credentials, enrollment, phones, preparingPhone, memory, services, notices, endpoints, timezone: values.scheduling.timezone,
    next: endpoints.length && !missing.length && !services.issue ? `Check ${endpoints.join(', ')} privately. Add --accept-endpoints to --apply and --start to approve these connections.` : next };
}

function confirmation(review, approved) {
  if (review.missing.length || review.services.issue) return review;
  if (review.endpoints.length && !approved) return { ...review, status: 'needs-confirmation' };
}

async function prepare(options, privateInputs, completed) {
  let review = inspect(options, privateInputs);
  const { preparingPhone, phones } = review;
  const blocked = confirmation(review, options['accept-endpoints']);
  if (blocked) return blocked;
  if (review.runtime !== 'stopped') return { ...review, status: 'stop-required',
    next: 'Run npm run status. Stop your instance with npm run stop before preparing a new build.' };
  requirePrivateHome();
  const privateNames = new Set([...Object.keys(review.credentials), ...review.destinations.flatMap(item => item.credentials)]);
  completed.push(...privateInputs.save([...privateNames]));
  setup(review.models.main, options, review.memory);
  completed.push('settings');
  const issues = await prepareTelegram(options, completed);
  function telegramStatus(value) {
    for (const item of value.connections) if (issues.has(item.id)) {
      item.conversation = 'unavailable';
      item.next = issues.get(item.id);
    }
    return value;
  }
  if (review.connections.some(item => item.channel === 'telegram')) review = telegramStatus(inspect({}, privateInputs));
  if (review.services.install.length) {
    if (!options.install) return { ...review, status: 'needs-install',
      next: 'Review the downloads. To approve, run npm run --silent setup -- --json --apply --install' +
        phones.filter(item => item.preparing).map(item => ' --repair ' + item.id).join('') + (review.endpoints.length ? ' --accept-endpoints.' : '.') };
    prepareEnvironment(settings().values.hindsight, review.services, completed);
    review = inspect({}, privateInputs);
    if (review.services.issue || review.services.install.length || review.missing.length) return review;
    setup(undefined, {}, review.memory);
  }
  if (preparingPhone) {
    const accounts = new Map();
    const results = new Map();
    for (const { id, preparing } of phones) if (preparing) {
      const result = await prepareLinqSetup(id, { accounts, interactive: !options.json });
      if (result.ready) completed.push(id + ' direct conversation');
      results.set(id, result);
    }
    review = inspect({}, privateInputs);
    for (const item of review.connections) if (results.has(item.id)) item.next = results.get(item.id).next;
    for (const item of review.phones) if (results.has(item.id)) Object.assign(item, results.get(item.id));
  }
  telegramStatus(review);
  const startFlags = review.endpoints.length ? '--start --accept-endpoints' : '--start';
  return { ...review, status: 'prepared', next: `Review the memory model and costs. Run npm run --silent setup -- --json ${startFlags} to build and start.` };
}

export async function setupCommand(args) {
  const completed = [];
  try {
    const { values } = parseArgs({ args, options: setupOptions });
    const privateInputs = readPrivateInputs();
    if (values.install && !values.apply) throw new Error('Review the downloads first. Use --apply --install together to approve installation.');
    if (values.start && Object.keys(values).some(key => !['start', 'json', 'accept-endpoints'].includes(key)))
      throw new Error('Use --json --start by itself after reviewing and applying your setup.');
    const start = () => {
      const review = inspect({}, privateInputs);
      return confirmation(review, !args.length || values['accept-endpoints']) ?? startPrepared(review, completed);
    };
    if (values.pair) {
      if (values.json || !process.stdin.isTTY || !process.stderr.isTTY || Object.keys(values).length !== 1)
        throw new Error('Use --pair with the connection ID alone in your private terminal after starting Jobber.');
      const { pairTelegram } = await import('./telegram-pair.mjs');
      await pairTelegram(values.pair);
      return;
    }
    if (values.credential) {
      if (!values.stdin) console.error('Use your own private terminal. Jobber stores these values as plaintext in your private .env file.');
      if (!await privateInputs.collect(values.credential, values)) throw new Error('Cancelled. No credentials changed.');
      console.log(JSON.stringify({ saved: privateInputs.save([values.credential]) }));
      return;
    }
    if (!args.length) {
      const { wizard } = await import('./setup-wizard.mjs');
      const result = await wizard({ inputs: privateInputs, review: options => inspect(options, privateInputs),
        prepare: options => prepare(options, privateInputs, completed), start });
      if (completed.length) console.log('Completed steps  ' + completed.join(', '));
      console.log(result.next);
      if (result.status === 'cancelled') process.exitCode = 1;
      return;
    }
    const report = values.start ? await start() : values.apply ? await prepare(values, privateInputs, completed) : inspect(values, privateInputs);
    console.log(JSON.stringify({ ...report, completed }, null, 2));
  } catch (error) {
    const next = error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check the setup options. Pass only the name to --credential and enter the value privately.' : error.message;
    if (args.includes('--json')) console.log(JSON.stringify({ status: 'blocked', completed, next }));
    else {
      if (completed.length) console.error('Completed steps  ' + completed.join(', '));
      console.error(next);
    }
    process.exitCode = 1;
  }
}
