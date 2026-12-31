import { loginManager, loginStatus } from './login.mjs';
import { previousLaunch } from './runtime-record.mjs';
import { activation, activationTarget, lockActivation, runtimeRecord, sameApproval } from './activation.mjs';
import { isDeepStrictEqual } from 'node:util';
import { modelReadiness } from './model-readiness.mjs';
import { verifyTelegram } from './telegram-setup.mjs';
import { TelegramIssue } from '../notifications/telegram-api.mjs';
import { telegramKeys } from './telegram-account.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { modelSettingsReport, validateModelSettings } from '../models/settings.mjs';
import { providers, memoryProviders } from '../models/connections.mjs';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { chatGptSetup } from './chatgpt-login.mjs';
import { command, featureFlags, reviewCommand } from './setup-commands.mjs';
import { downloadConsent, installSoftware, softwareReview } from './setup-software.mjs';
import { setupGuidance } from './setup-guidance.mjs';
import { selection } from './models.mjs';
import { privateInputs as readPrivateInputs, providerKeys } from './setup-credentials.mjs';
import { configPath, defaults, directKeyIssue, envPath, home, memoryBinding, memoryKey, memoryInputIssue, previewSettings, readSettingsFile, settings, setupCandidate, setup } from './settings.mjs';
import { servicePlan, prepareEnvironment } from './setup-services.mjs';
import { memoryConnection, memoryModelLabel, memoryPlan, memoryProvider, memorySetup, separateCloud } from './managed-memory.mjs';
import { checkMemorySignIn, signInSteps, usesEvePlan } from './setup-memory.mjs';
import { startupProgress } from './setup-progress.mjs';
import { run, runStage, runningSetup, startPrepared } from './setup-start.mjs';
import { inspectLinqSetup, prepareLinqSetup } from './linq-setup.mjs';
import { linqInputs } from './linq-settings.mjs';
import { connectionReview, connectionChanges, connectionImpact, selectedConnections } from './connections.mjs';

function resumeInstallation(endpoints, feature = []) {
  const approval = endpoints.length ? ' --accept-endpoints' : '';
  return 'Settings saved. Check the downloads' + (endpoints.length ? ' and ' + endpoints.join(', ') : '') +
    ' before approving installation.\n' + reviewCommand + ' --apply --install' + featureFlags(feature) + approval;
}

function recordedState() {
  return runtimeRecord()?.state ?? 'stopped';
}

// A saved model can precede both the search key and the optional checklist.
// Never infer an answer from the legacy terminal connection projection.
function needsChecklist(saved, record) {
  return saved.checklistPending || (saved.connections === undefined && !saved.setupChannel && !saved.linq && !previousLaunch(record));
}

async function inspect(options, privateInputs, { reviewSoftware = true } = {}) {
  const saved = readSettingsFile();
  const proposed = connectionChanges(saved, options);
  const { connections } = proposed;
  const channel = connections.length === 1 ? connections[0].channel : undefined;
  const retained = new Set(selectedConnections(saved).map(item => item.id));
  const overview = connectionReview(proposed, undefined, retained);
  const selected = new Set(['channel', 'repair', 'telegram-poll', 'telegram-webhook']
    .flatMap(key => options[key] ?? []).map(id => id === 'imessage' ? 'linq' : id));
  for (const id of options.deferredPhones ?? []) selected.delete(id);
  const repairs = overview.connections.filter(item => retained.has(item.id) && selected.has(item.id) &&
    ['linq', 'telegram'].includes(item.channel)).map(item => item.id);
  const phones = overview.connections.filter(entry => entry.channel === 'linq').map(entry => {
    const { id } = entry;
    const phone = { id, preparing: selected.has(id), ...inspectLinqSetup(id, { config: proposed, retained: retained.has(id) }) };
    if (!phone.ready) entry.next = phone.next;
    return phone;
  });
  const enrollment = phones.find(item => item.id === 'linq');
  const missing = [];
  const current = saved.models?.main;
  const requested = options.provider === undefined && options.model === undefined
    ? { ...options, provider: current?.provider, model: current?.model } : options;
  const main = requested.provider && requested.model && selection(requested, current);
  if (!main) {
    if (!options.provider) missing.push('provider');
    if (!options.model) missing.push('model');
  }
  const record = runtimeRecord();
  const runtime = record?.state ?? 'stopped';
  const removing = [...(options.remove ?? []), ...(options['remove-destination'] ?? [])];
  const candidate = setupCandidate(saved, main, options, proposed);
  const { values, sources, generationEndpoints, generationShellInputs } = previewSettings(candidate);
  if (!values.scheduling.timezone) missing.push('timezone');
  const address = new URL(values.hindsight.url);
  for (const [option, path, actual] of [
    ['memory', 'hindsight.mode', values.hindsight.mode], ['memory-url', 'hindsight.url', values.hindsight.url],
    ['memory-provider', 'hindsight.provider', values.hindsight.provider], ['memory-model', 'hindsight.model', values.hindsight.model], ['timezone', 'scheduling.timezone', values.scheduling.timezone],
  ]) if (options[option] && options[option] !== actual) {
    if (option === 'memory-url' && URL.parse(options[option])?.href === address.href) continue;
    throw new Error(`${sources[path]} overrides --${option}. Update that setting before changing it here.`);
  }
  const provider = values.hindsight.provider ?? memoryProvider(main?.provider);
  let resolved;
  const generation = () => resolved ??= memorySetup(values.hindsight, main, saved.hindsight);
  const services = servicePlan({ ...values.hindsight, provider }, generation);
  // Keep a saved connection usable until its replacement is installed.
  // Fresh drafts can still be saved and resumed before downloading.
  const previous = saved.hindsight;
  const replacing = previous?.mode === 'external' || previous?.provider && previous.provider !== provider &&
    (services.hindsightInstalled || previous.model);
  if (runtime === 'stopped' && services.managed && services.install.length && replacing)
    services.installBeforeSave = true;
  const memory = { mode: values.hindsight.mode, origin: address.origin };
  const manualInputs = [];
  // Startup and memory sign-in need service prerequisites only.
  const plan = reviewSoftware
    ? softwareReview({ feature: options.feature, connections: overview.connections, install: services.install })
    : { downloads: services.install };
  const login = { ...loginStatus(home), selected: candidate.login };
  if (options.login === 'yes' && !login.supported)
    throw new Error(login.reason + ' ' + login.next);
  const heartbeat = record?.dailyWakeUp;
  const lastHeartbeat = heartbeat && { status: heartbeat.status, timing: heartbeat.schedule?.expression, source: 'last startup' };
  const checklistPending = needsChecklist(saved, record);
  const result = { ...overview, login, checklistPending, previousLaunch: previousLaunch(record), lastHeartbeat, repairs, enrollment, phones, removing, manualInputs, repairing: options.repair ?? [], status: 'needs-input',
    channel, runtime, nextAction: 'input', runtimeSource: 'local record only', missing, services, memory, timezone: values.scheduling.timezone,
    ...plan, ...setupGuidance(values, services, plan.downloads), next: 'Choose ' + missing.map(name => '--' + name).join(', ') + '.' };
  if (!main) {
    if (options.provider === 'chatgpt') result.notices.push(chatGptSetup);
    const key = providerKeys[options.provider];
    result.credentials = { AGENT_DATA_API_KEY: privateInputs.source('AGENT_DATA_API_KEY') };
    if (typeof key === 'string') {
      result.credentials[key] = privateInputs.source(key);
      if (!providers[options.provider].optionalKey && !privateInput(key)?.trim()) missing.push(key);
      const issue = directKeyIssue(key);
      if (issue) {
        manualInputs.push(key);
        result.notices.push(issue);
      }
    }
    return result;
  }
  const choices = modelSettingsReport(values.models);
  const { effective: models, quickIssue, quickSource } = choices;
  result.modelReadiness = await modelReadiness(choices, { proposedMain: !isDeepStrictEqual(current, main) });
  // Keep setup's validation before any private input is saved. A rejected
  // provider ID should still leave the other roles visible.
  try { validateModelSettings(candidate, { review: true }); }
  catch (error) { error.modelReadiness = result.modelReadiness; throw error; }
  if (!services.managed || services.hindsightInstalled || !provider)
    Object.assign(memory, generation());
  else {
    memory.provider = provider;
    memory.chatgpt = provider.toLowerCase() === 'chatgpt';
    memory.model = values.hindsight.model;
    memory.message = memory.model ? 'Hindsight will check the configured model after installation.' :
      `Hindsight will resolve the model for ${provider} after installation. Review it before starting.`;
    if (memory.chatgpt) memory.message += ' ' + memoryPlan;
  }
  if (memory.defaultModel || memory.requiresModel) missing.push('memory-model');
  // The wizard already covers general access, billing and storage at
  // the corresponding steps. Preserve the self-contained JSON review.
  const notices = options.json ? [...overview.notices,
    'Jobber runs Eve and local PostgreSQL for schedules. ' + (services.managed ? 'Local Hindsight needs disk space and RAM. Retrieval uses CPU by default.' : 'You run the external Hindsight API.'),
    'Starting may resume scheduled work and pending deliveries. Model, memory, search and messaging providers can charge for usage. Setup sends no test messages or searches.',
  ] : [];
  if (removing.length || options.checked?.size || options['withdraw-updates']?.length || options['restore-updates']?.length)
    notices.push(...connectionImpact(saved, proposed));
  if (options.json && overview.connections.some(item => item.channel === 'telegram'))
    notices.push('Applying Telegram setup checks bot identity and webhook settings. Use polling only with a dedicated bot. Telegram cannot rule out another poller. Starting can interrupt it. Groups keep native mentions, commands and replies.');
  const preparingPhone = phones.some(item => item.preparing);
  if (options.json && preparingPhone) notices.push('Setup checks assigned lines and direct chat participants. Shared lines need an eligible contact and an inbound text first.');
  if (phones.length && (options.json || overview.connections.some(item => item.listenerMode === 'local'))) notices.push('Starting can register Linq subscriptions for messages and reactions. Stopping can remove owned subscriptions. If registration is uncertain, compare the private listener receipt with Linq before retrying. See docs/linq.md.');

  const keys = new Set();
  const chatFields = new Set();
  const chat = new Set(Object.values(models).filter(Boolean).map(choice => choice.provider));
  for (const id of chat) {
    if (!Object.hasOwn(providers, id)) throw new Error('Choose an installed model provider.');
    const { key, required, optionalKey } = providers[id];
    if (key && (!optionalKey || privateInput(key)?.trim())) keys.add(key);
    for (const field of required) chatFields.add(field);
  }
  for (const field of chatFields) if (!privateInput(field)?.trim()) missing.push(field);
  if (options.json && usesEvePlan(models)) notices.push(chatGptSetup);
  const priority = Object.keys(models).filter(role => models[role]?.speed === 'fast' ||
    (models[role]?.provider === 'chatgpt' && models[role].model.trim().endsWith('-fast')));
  if (priority.length) notices.push(`Priority requested for ${priority.join(', ')}. Availability and charges depend on the connection.`);
  if (quickSource === 'JOBBER_QUICK_MODEL' && models.quick)
    notices.push('JOBBER_QUICK_MODEL overrides quick review and uses the direct OpenAI connection. Check billing with that provider.');
  if (!options.memoryOnly) keys.add('AGENT_DATA_API_KEY');
  if (privateInputs.source('HINDSIGHT_API_KEY') === 'entered' && memoryBinding.address !== values.hindsight.url)
    privateInputs.discard(['HINDSIGHT_API_KEY']);
  const accessKey = memoryKey(values.hindsight.url);
  if (accessKey) keys.add('HINDSIGHT_API_KEY');
  else if (process.env.HINDSIGHT_API_KEY) notices.push('The saved Hindsight key belongs to another address. Jobber will leave it out. Enter a matching key here if the new service requires one.');
  if (memory.credential && !memory.optionalKey) keys.add(memory.credential);
  const required = [...keys];
  if (memory.credential && memory.optionalKey) keys.add(memory.credential);
  // Save the owner's approved draft before installation. Only the installed
  // Hindsight provider decides which generation credentials are required.
  if (services.managed && !services.hindsightInstalled) {
    const { credential } = memoryConnection(provider);
    if (credential && privateInputs.source(credential) === 'entered') keys.add(credential);
  }
  for (const item of overview.connections) if (item.channel === 'telegram')
    for (const key of item.credentials) keys.add(key);
  for (const { id } of phones) {
    for (const name of Object.values(linqInputs(id))) keys.add(name);
  }
  for (const key of required) if (!(key === 'HINDSIGHT_API_KEY' ? accessKey : privateInput(key))?.trim()) missing.push(key);
  for (const destination of overview.destinations)
    for (const name of destination.credentials) keys.add(name);
  // Only save the selected connections’ drafts. Include keyless choices
  // after the required-key check. Review and logs expose names only.
  const staged = [...chat].flatMap(id => [providers[id].key, ...providers[id].fields]);
  if (services.managed && provider) {
    const target = memoryProviders[provider];
    staged.push('HINDSIGHT_API_LLM_API_KEY', 'HINDSIGHT_API_LLM_BASE_URL', ...(target?.memoryFields ?? []));
    if (target && !separateCloud(target)) staged.push(...target.fields, target.key);
  }
  if (services.builtin && provider !== 'llamacpp') staged.push(...memoryProviders.llamacpp.memoryFields);
  for (const name of privateInputs.entered(staged)) keys.add(name);
  const credentials = Object.fromEntries([...keys].map(name => [name, privateInputs.source(name)]));
  const endpoints = [];
  if (!options.memoryOnly) {
    const searchIssue = directKeyIssue('AGENT_DATA_API_KEY');
    if (searchIssue) throw new Error(searchIssue);
    if (process.env.AGENT_DATA_BASE_URL) endpoints.push('AGENT_DATA_BASE_URL');
  }
  for (const { id, key, fields, cloud } of Object.values(providers)) {
    const selected = chat.has(id) || keys.has(key);
    if (!fields.length || cloud && !selected) continue;
    const issue = key && privateInput(key)?.trim() && directKeyIssue(key);
    if (issue) throw new Error(issue);
    if (!selected || cloud && !chat.has(id)) continue;
    for (const field of fields) {
      if (field.includes('URL') && !publicBase(id, privateInput(field)) && !endpoints.includes(field)) endpoints.push(field);
    }
  }
  for (const name of generationEndpoints) if (!endpoints.includes(name)) endpoints.push(name);
  // An external server receives conversation data even without an API key.
  // https://eve.dev/docs/memory#hindsight
  if (!services.managed && (accessKey || address.href !== new URL(defaults().hindsight.url).href))
    endpoints.push('HINDSIGHT_API_URL');
  if (services.managed && process.env.HINDSIGHT_API_LLM_API_KEY && saved.hindsight?.provider && provider !== saved.hindsight.provider)
    endpoints.push('the new Hindsight provider');
  if (endpoints.length) notices.push('Check where data and any keys will go before approving ' + endpoints.join(', ') + '.');
  if (memory.missing?.length) missing.push(...memory.missing);
  if (!missing.length) result.status = services.issue ? 'blocked' : 'review';
  const advice = [];
  for (const name of missing) {
    if (name === 'memory-provider') continue;
    const issue = directKeyIssue(name) ?? memoryInputIssue(name, generationShellInputs) ??
      (name.endsWith('_LITELLMROUTER_CONFIG') ? 'Set ' + name + ' privately. Include a model_list deployment with model_name "default".' : undefined) ??
      (chatFields.has(name) ? 'Set ' + name + ' for the selected model connection and repeat setup.' : undefined) ??
      (memory.missing?.includes(name) && 'Set ' + name + ' for the selected memory service before continuing.');
    if (issue) {
      manualInputs.push(name);
      advice.push(issue);
    }
  }
  const firstKey = missing.find(name => Object.hasOwn(credentials, name));
  let next = advice.length ? advice.join(' ') : services.issue ?? (missing.includes('timezone') ? 'Supply your IANA time zone with --timezone and review again.'
    : missing.includes('memory-model') || missing.includes('memory-provider') ? memory.message
    : firstKey ? `Enter this privately, then repeat your review with the same choices. In your own terminal run\n${command('setup', '--credential')} ${firstKey}`
    : memory.missing?.length ? memory.message
    : missing.length ? 'Supply the missing inputs and review again.' : 'Review these choices before repeating with --apply.');
  if (!missing.length && !services.issue) {
    if (plan.downloads.length && runtime === 'stopped' && Object.keys(options).every(name => name === 'json'))
      next = resumeInstallation(endpoints);
    else if (memory.chatgpt && saved.hindsight?.model && Object.keys(options).every(name => name === 'json'))
      next = signInSteps(models);
    else if (endpoints.length)
      next = `Check ${endpoints.join(', ')} privately. Include --accept-endpoints separately when you approve --apply and --start.`;
  }
  // Derive the next action from this host, not from a wizard progress flag.
  if (!missing.length && !services.issue) {
    result.nextAction = runtime !== 'stopped' ? 'review'
      : plan.downloads.length ? (services.managed && !memory.model ? 'install' : 'install-start')
      : options.json && services.managed && saved.models?.main && !saved.hindsight?.model ? 'memory-model' : 'start';
  }
  // A maintenance save can leave an early guided setup unanswered. Use
  // the same remaining action for review, apply and the startup gate.
  if (candidate.checklistPending && !options.memoryOnly && !options.channel?.length &&
      !missing.length && !services.issue && runtime === 'stopped') {
    result.nextAction = 'checklist';
    next = 'Finish the connection checklist with ' + command('setup') +
      ' or explicitly include --channel terminal with --apply to skip extras.';
  }
  if (result.nextAction === 'review') {
    const hindsight = { ...values.hindsight, provider: memory.provider, model: memory.model };
    Object.assign(result, activation(record, { ...values, hindsight }, models, credentials, memory));
    const changeOwner = options.login !== undefined && Boolean(record.foreground) !== candidate.login;
    if (result.nextAction !== 'review' && (repairs.length || changeOwner)) result.nextAction = 'restart-jobber';
    if (result.nextAction === 'review') next = 'Cannot verify the running services. Check ' + command('status') + ' before applying changes.';
    else if (result.nextAction.startsWith('restart-')) {
      result.restart = result.nextAction.slice('restart-'.length);
      notices.push(result.restart === 'hindsight'
        ? 'Jobber may miss details from messages during the restart.'
        : 'Restarting Jobber interrupts active work and listeners. Startup can resume scheduled work and deliveries.');
      next = 'Repeat the reviewed choices with --apply --restart ' + result.restart + (endpoints.length ? ' --accept-endpoints' : '') + '.';
    }
  }
  // A running listener can outlive a damaged installation. Keep its
  // warning, but an intent-only save consumes no software or new listener.
  if (result.nextAction === 'save' && !options.feature?.length && !repairs.length &&
      result.software?.some(item => item.id === 'linq' && !item.ready)) {
    notices.push('The Linq CLI needs attention before a future restart. Check the local listener with ' + command('status') + '.');
    result.downloads = services.install;
  }
  return { ...result, models, quickIssue, credentials, preparingPhone, notices, endpoints, next };
}

function confirmation(review, approved, pendingInputs = []) {
  // Deferring a choice or returning to the wizard can leave specific
  // inputs open. Every other prerequisite, including endpoint consent, still applies.
  if (review.services.issue || review.missing.some(name => !pendingInputs.includes(name))) return review;
  if (review.endpoints.length && !approved) return { ...review, status: 'needs-confirmation' };
}

async function installDownloads(review, options, privateInputs, completed, approveInstall, resume) {
  const pending = await downloadConsent(review, options.install, approveInstall, resume);
  if (pending) return pending;
  const services = review.services;
  if (services.installBeforeSave) {
    privateInputs.verify();
    if (recordedState() !== 'stopped') throw new Error('Jobber started during setup. Review it again before installing.');
  }
  if (services.install.length) {
    try {
      prepareEnvironment(services, completed, { interactive: !options.json });
    } catch (error) {
      if (!options.json && (services.builtin || services.installBeforeSave))
        return { ...review, status: 'memory-install-failed', next: error.message };
      error.resume = resume;
      throw error;
    }
  }
  installSoftware(review.software, completed, resume);
}

async function prepare(options, privateInputs, completed, approveInstall, askMemory) {
  let review = await inspect(options, privateInputs);
  const blocked = confirmation(review, options['accept-endpoints'], options.memoryOnly && options.defer ? ['memory-model'] : []);
  if (blocked) return blocked;
  const active = review.runtime !== 'stopped';
  if (options.memoryOnly && (active || !review.checklistPending))
    return { ...review, status: 'needs-confirmation', next: 'The installation changed. Reopen setup to review it.' };
  if (review.nextAction === 'review' || options.restart !== review.restart || options.defer && review.restart ||
      options.approved && !sameApproval(options.approved, review))
    return { ...review, status: 'needs-confirmation', next: 'Review the current action before applying changes. ' + review.next };
  if (review.services.installBeforeSave) {
    const resume = 'Settings unchanged. Review the downloads and repeat the same choices with --apply --install to approve them.';
    const pending = await installDownloads(review, options, privateInputs, completed, approveInstall, resume);
    if (pending) return pending;
    // The installed Hindsight client determines readiness. Keep the
    // activation and private-file checks at the actual publication below.
    const approvedEndpoints = review.endpoints;
    review = await inspect(options, privateInputs);
    const promptable = review.manualInputs.length ? [] : ['memory-model', review.memory.credential];
    if (review.runtime !== 'stopped' || review.downloads.length || confirmation(review, options['accept-endpoints'], promptable) ||
        review.endpoints.some(name => !approvedEndpoints.includes(name)))
      return { ...review, status: 'needs-confirmation', next: 'Settings unchanged. Review the new requirements before applying changes. ' + review.next };
    if (review.missing.length) {
      // Only the installed client can identify the required model and key.
      // Recheck the draft before the picker can use its account.
      privateInputs.verify();
      return options.json
        ? { ...review, next: 'Software installed. Settings unchanged. Repeat the review with the same choices. ' + review.next }
        : { ...review, status: 'memory-model' };
    }
  }
  // Install only the reviewed listener before touching a running service.
  // Reuse the standalone installer, then recheck the activation target.
  if (active && review.downloads.length && options.approved && !review.services.install.length &&
      review.downloads.every(label => options.approved.downloads.includes(label)) &&
      [...options.checked?.values() ?? []].some(item => item.linq && !item.linq.manual)) {
    installSoftware(review.software, completed, command('setup'));
    review = await inspect(options, privateInputs);
    if (!sameApproval(options.approved, review) || confirmation(review, options['accept-endpoints']))
      return { ...review, status: 'needs-confirmation', next: 'Review the current settings before restarting.' };
  }
  if (active && review.downloads.length)
    return { ...review, status: 'needs-install', next: 'Stop Jobber and review the required software before applying this change.' };
  if (active && review.restart && review.memory.chatgpt) {
    privateInputs.verify();
    const pending = await checkMemorySignIn(review, privateInputs.committed().hindsight, { interactive: !options.json, draft: true });
    if (pending) return { ...pending, next: 'Draft not saved. Jobber is still running. Reopen guided setup to finish the Hindsight sign-in and approve the change.\n' + command('setup') };
  }
  const release = active ? lockActivation() : undefined;
  try {
    if (active && runtimeRecord()?.startedAt !== review[activationTarget].startedAt)
      throw new Error('Jobber restarted during setup. Review it again before saving.');
    return await applyReview(review, options, privateInputs, completed, approveInstall, askMemory);
  } finally { release?.(); }
}

async function applyReview(review, options, privateInputs, completed, approveInstall, askMemory) {
  const { phones, restart } = review;
  const issues = new Map();
  const lines = new Map();
  if (options.json) {
    // The CLI already has its private inputs. Resolve selected receivers
    // before the settings write, preserving any previously working bot.
    const ids = new Set([options.channel, options.repair, options['telegram-poll'], options['telegram-webhook']].flat());
    const saved = readSettingsFile();
    const config = connectionChanges(saved, options);
    const { connections } = config;
    const retained = new Map(selectedConnections(saved).map(item => [item.id, item]));
    options.connectionSource = saved;
    for (const entry of connections) {
      const { id, telegram } = entry;
      if (!telegram || !ids.has(id)) continue;
      const previous = retained.get(id);
      const complete = telegramKeys(id, telegram.mode).every(name => process.env[name]?.trim());
      if (!complete && !previous?.telegram?.botId) continue;
      let checked;
      try {
        if (!complete) throw new TelegramIssue('Restore the missing Telegram credentials and repeat setup.');
        checked = await verifyTelegram(entry, connections, telegram.mode);
      } catch (error) {
        if (!(error instanceof TelegramIssue)) throw error;
        issues.set(id, error.message);
        checked = previous?.telegram ? { telegram: previous.telegram } : { telegram: { mode: telegram.mode } };
      }
      Object.assign(entry, checked);
      (options.checked ??= new Map()).set(id, checked);
    }
    const accounts = new Map();
    for (const { id, preparing } of phones) if (preparing) {
      const { checked, ready, next, missing } = await prepareLinqSetup(id, { accounts, config });
      if (checked) {
        (options.checked ??= new Map()).set(id, checked);
        Object.assign(connections.find(item => item.id === id), checked);
      }
      lines.set(id, { ready, next, missing });
    }
  }
  const active = review.runtime !== 'stopped';
  if (active && options.json) {
    for (const id of review.repairs) {
      const issue = issues.get(id) ?? (!options.checked?.has(id) && (lines.get(id)?.next || 'Check the saved credentials.'));
      if (issue) return { ...review, status: 'blocked', next: id + ' repair failed. ' + issue + ' The running service is unchanged.' };
    }
  }
  if (options.json && options.checked?.size && active) {
    // Identity checks can replace the proposed registration. Reassess the
    // actual inputs once without repeating a provider call.
    const checked = await inspect(options, privateInputs);
    if (checked.nextAction !== review.nextAction || checked[activationTarget]?.startedAt !== review[activationTarget]?.startedAt)
      return { ...checked, status: 'needs-confirmation', next: 'The verified connection changed the action. ' + checked.next };
    review = checked;
  } else if (options.checked?.size) selectedConnections(connectionChanges(readSettingsFile(), options));
  function stopForRestart() {
    run('stop', true);
    if (recordedState() !== 'stopped') throw new Error('Cannot verify shutdown. Check status. Credentials remain unchanged.');
    completed.push('stopped Jobber');
  }
  try {
    const release = !active && existsSync(home) ? lockActivation() : undefined;
    try {
      if (!active && recordedState() !== 'stopped') throw new Error('Jobber started during setup. Review it again before saving.');
      setup(review.models.main, options, review.memory, completed, privateInputs, {
        names: Object.keys(review.credentials), beforeSave: restart === 'jobber' ? stopForRestart : undefined,
      });
      if (options.login === 'no' && review.login.installed) {
        loginManager(home).remove();
        completed.push('removed login registration');
      }
    } finally { release?.(); }
  } catch (error) {
    if (completed.includes('settings')) error.resume = reviewCommand + featureFlags(options.feature ?? []);
    throw error;
  }
  if (active) {
    if (!restart) return { ...review, status: 'saved', next: review.modelReadiness.main.status === 'blocked'
      ? 'Settings saved. Check the main model before starting a new turn. ' + review.modelReadiness.main.next
      : 'Settings saved. Active work keeps its model. The next turn uses your saved choice.' };
    let current;
    if (restart === 'jobber') {
      const { buildState } = await import('./runtime.mjs');
      let build = true;
      try { build = buildState(import.meta.dirname + '/..').pendingBuild; } catch { /* A changed route requires a build. */ }
      const next = [...options.checked?.values() ?? []].some(item => item.telegram) ? 'Pair Telegram' : 'Check connections';
      const progress = options.json ? undefined : startupProgress(next);
      try {
        if (build) {
          await runStage('build', progress);
          completed.push('build');
        }
        privateInputs.verify();
        current = JSON.parse(await runStage('start', progress));
      } finally { progress?.finish(Boolean(current)); }
    } else {
      const target = review[activationTarget];
      current = JSON.parse(run('refresh-memory', true, { startedAt: target.startedAt, generation: target.inputs.generation }));
    }
    completed.push('restarted ' + restart);
    return runningSetup(review, { current, interactive: !options.json });
  }
  if (options.defer) return { ...review, status: 'deferred' };
  if (!options.json) console.error('\nSettings saved. Checking selected services and software…');
  for (const [id, checked] of options.checked ?? []) {
    if (checked.telegram && !issues.has(id)) completed.push(id + ' identity and receiver check');
    if (checked.linq?.chatId) completed.push(id + ' direct conversation');
  }
  function accountStatus(value) {
    for (const item of value.phones) if (lines.has(item.id)) Object.assign(item, lines.get(item.id));
    for (const item of value.connections) if (lines.has(item.id)) item.next = lines.get(item.id).next;
    for (const item of value.connections) if (issues.has(item.id)) {
      item.conversation = 'unavailable';
      item.next = issues.get(item.id);
    }
    return value;
  }
  // Re-read the saved state so an interrupted install never needs to replay
  // a removal or a completed registration.
  const remaining = options.memoryOnly ? { memoryOnly: true } : options.feature ? { feature: options.feature } : {};
  review = accountStatus(await inspect(remaining, privateInputs));
  if (review.downloads.length) {
    const resume = resumeInstallation(review.endpoints, options.feature);
    const pending = await installDownloads(review, options, privateInputs, completed, approveInstall, resume);
    if (pending) return pending;
    const services = review.services;
    review = accountStatus(await inspect(remaining, privateInputs));
    // Only the installed parser can say whether an indexed member is
    // active. Return for a separate file and software decision before use.
    if (!options.json && !services.builtin && review.services.builtin)
      return { ...review, status: 'memory-builtin' };
    // Hindsight's installed provider decides whether it needs an API key.
    // Continue from this writer’s committed values. Never replay receivers.
    const { credential } = review.memory;
    if (askMemory && credential && review.missing.includes(credential) &&
        !review.manualInputs.includes(credential) && !review.services.issue) {
      if (!await askMemory(review.memory, privateInputs)) return { status: 'memory-paused' };
      completed.push(...privateInputs.save([credential]));
      review = accountStatus(await inspect(remaining, privateInputs));
    }
    if (!options.json && (review.memory.defaultModel || review.memory.requiresModel) && !review.services.issue)
      return { ...review, status: 'memory-model' };
    if (review.services.issue || review.missing.length) return review;
    if (review.downloads.length) return { ...review, status: 'needs-install', next: resume };
    if (services.install.length && options.json) setup(undefined, {}, review.memory, undefined, privateInputs);
  }
  if (review.nextAction === 'checklist') return { ...review, status: 'needs-preparation' };
  if (options.json && review.memory.chatgpt) {
    const pending = await checkMemorySignIn(review, settings().values.hindsight);
    if (pending) return pending;
  }
  if (options.memoryOnly) return { ...review, status: 'memory-ready' };
  if (!options.json && review.nextAction === 'memory-model' && !options['memory-model'])
    return { ...review, status: 'memory-model' };
  return { ...review, status: 'prepared', next: startInstructions(review) };
}

function startInstructions(review) {
  const startFlags = review.endpoints.length ? '--start --accept-endpoints' : '--start';
  const endpoints = review.endpoints.length ? 'Check ' + review.endpoints.join(', ') + ' privately. ' : '';
  return endpoints + `Review memory, costs and destinations. To approve building and starting scheduled work and deliveries, run\n${reviewCommand} ${startFlags}`;
}

export async function runSetup(operation, values, completed) {
  const privateInputs = readPrivateInputs();
  if (operation === 'memory-login') {
    const review = await inspect({}, privateInputs, { reviewSoftware: false });
    if (!review.memory.chatgpt || !review.services.hindsightInstalled || !settings().values.hindsight.model)
      throw new Error('Prepare managed Hindsight with ChatGPT before requesting memory sign-in.');
    if (usesEvePlan(review.models))
      console.error(`If needed, finish Eve sign-in first with ${command('models', 'login')}.`);
    console.error(review.memory.message);
    const pending = await checkMemorySignIn(review, settings().values.hindsight, { interactive: true, standalone: true });
    if (pending) {
      console.error(pending.next);
      process.exitCode = 1;
    } else if (review.runtime !== 'stopped')
      console.error(`Check ${command('status')}. Restart Jobber after repairing a running memory service.`);
    else console.error(review.nextAction === 'checklist' || review.missing.length || review.services.issue ? review.next : startInstructions(review));
    return;
  }
  if (operation === 'configure') {
    const main = selection(values, readSettingsFile().models?.main);
    const memory = setup(main, undefined, undefined, completed, privateInputs);
    const { models, workspace } = settings().values;
    const { quickIssue } = modelSettingsReport(models);
    if (quickIssue) console.error('Quick review unavailable. ' + quickIssue);
    console.log(`Saved main model  ${main.provider} / ${main.model} (${main.reasoning}). Access and inference are unverified.`);
    console.log(memory);
    console.log('Jobber settings  ' + configPath);
    console.log('Provider secrets  ' + envPath);
    console.log('Notification preferences  ' + join(workspace, 'notification-preferences.md'));
    console.log('Setup preserves existing files. No services or model calls were started.');
    return;
  }
  const start = async (approve, prepared, progress) => {
    const review = prepared ?? await inspect({ json: values.json }, privateInputs, { reviewSoftware: false });
    if (review.nextAction === 'checklist') return { ...review, status: 'needs-preparation' };
    const confirmed = approve ? await approve(review) : values['accept-endpoints'];
    if (approve && !confirmed) return;
    return confirmation(review, confirmed) ?? startPrepared(review, completed, privateInputs, { interactive: Boolean(approve), ...progress });
  };
  if (operation === 'pair') {
    const { pairTelegram } = await import('./telegram-pair.mjs');
    await pairTelegram(values.pair);
    return;
  }
  if (operation === 'credential') {
    if (!values.stdin) console.error('Use your own terminal. Jobber masks input and stores it as plaintext in your private .env file. Saved model and agent-data keys take precedence.');
    if (!await privateInputs.collect(values.credential, values)) throw new Error('Cancelled. No credentials changed.');
    const release = existsSync(home) ? lockActivation() : undefined;
    try {
      if (recordedState() !== 'stopped') throw new Error('Use guided setup to review the restart before replacing a running credential, or stop Jobber first.');
      console.log(JSON.stringify({ saved: privateInputs.save([values.credential]), next: 'Repeat the review with your previous choices. To review saved settings, run\n' + reviewCommand }));
    } finally { release?.(); }
    return;
  }
  if (operation === 'wizard') {
    const { wizard } = await import('./setup-wizard.mjs');
    const record = runtimeRecord();
    return wizard({ inputs: privateInputs, runtime: record?.state ?? 'stopped', needsChecklist: saved => needsChecklist(saved, record), check: () => runningSetup(),
      review: options => inspect(options, privateInputs),
      prepare: (options, approveInstall, askMemory) => prepare(options, privateInputs, completed, approveInstall, askMemory), start });
  }
  const report = values.start ? await start() : values.apply ? await prepare(values, privateInputs, completed) : await inspect(values, privateInputs);
  if (report.memory?.model) report.memory.model = memoryModelLabel(report.memory.model);
  console.log(JSON.stringify({ ...report, completed }, null, 2));
}
