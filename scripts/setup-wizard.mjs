import { choiceList } from './choice-list.mjs';
import { editCloud } from './setup-cloud.mjs';
import { editServer } from './setup-server.mjs';
import { accountKey, showCredentialHelp } from './setup-account.mjs';
import { existsSync } from 'node:fs';
import { readNotificationPreferences } from '../notifications/preferences.mjs';
import { showModelReadiness } from './model-readiness.mjs';
import { MultiLinePrompt } from '@clack/core';
import { confirm, password, text } from '@clack/prompts';
import { approve, approveDownloads, ask, cancel, channelCheck, choose, chooseExplicit, connectionSummary, field, output, pickFeatures, prose, say, section, showSoftware } from './setup-prompts.mjs';
import { credentialHelp, heartbeatGuidance, privateEntry } from './setup-guidance.mjs';
import { languageModels, privateEndpoint } from '../models/discovery.mjs';
import { quickSource } from '../models/settings.mjs';
import { privateInput } from '../models/direct-endpoints.mjs';
import { chatGptSetup, login } from './chatgpt-login.mjs';
import { checkMemorySignIn, memoryPlanModels, usesEvePlan } from './setup-memory.mjs';
import { pickProvider, memoryInventory, findGatewayDefault, modelLists, pickModelChoice, tuneSelection } from './model-picker.mjs';
import { assistantNotices, connectionChanges, selectedConnections } from './connections.mjs';
import { automatic, chooseClient } from './client-setup.mjs';
import { clients } from './assistant-clients.mjs';
import { additions, removals, updateDestinations, visitOrder } from './setup-channels.mjs';
import { linqCredential, linqInputs } from './linq-settings.mjs';
import { prepareLinqSetup } from './linq-setup.mjs';
import { setupBot } from './telegram-setup.mjs';
import { telegramKeys } from './telegram-account.mjs';
import { providers, providerKeys, memoryProviders, memoryField, serverURL } from '../models/connections.mjs';
import { ownerCommand } from './setup-commands.mjs';
import { canOpenTerminal } from './terminal.mjs';
import { openTerminal, scheduleWarning } from './setup-start.mjs';
import { finished, guideConnections, phoneHeading } from './setup-connections.mjs';
import { memoryConnection, memoryModelLabel, memoryProvider, supportsManagedAddress } from './managed-memory.mjs';
import { modelPath, cachedFile, defaultFile, defaultRepo, defaultBytes, fileIssue, ggufPath } from './llamacpp.mjs';
import { servicePlan } from './setup-services.mjs';
import { defaultNotificationPreferences, defaults, directKeyIssue, home, launchShell, hindsightAddressIssue, previewSettings, readSettingsFile, setupCandidate } from './settings.mjs';

// Keep the approval screen about what will happen. Credentials, build
// metadata and installation estimates stay available in technical details.
// https://design-system.service.gov.uk/patterns/check-answers/
function showModelIssues(report) {
  const messages = new Set();
  for (const role of ['main', 'quick', 'deep']) {
    const item = report[role];
    if (item.next && (role === 'quick' || item.status === 'blocked' || item.status === 'unknown-capacity')) messages.add(item.next);
  }
  for (const message of messages) say(message);
}

function showDetails(review) {
  say('');
  field('Private home  ', review.host.home);
  prose('Credentials  ' + Object.entries(review.credentials).map(([name, source]) => name + ' (' + source + ')').join(', '));
  say('');
  showModelReadiness(review.modelReadiness, prose);
  if (usesEvePlan(review.models)) say(chatGptSetup);
  say('');
  // ChatGPT guidance can include a quoted private command.
  if (review.memory.chatgpt) say(review.memory.message);
  else prose(review.memory.message);
  say(review.memory.origin);
  say('');
  for (const line of heartbeatGuidance(review.timezone)) prose(line);
  say('');
  for (const item of review.connections) {
    prose(connectionSummary(item));
    say(item.next);
  }
  say('');
  for (const line of review.services.guidance) prose(line);
  showSoftware(review);
}

async function editPreferences(view, draft) {
  say('');
  for (const line of heartbeatGuidance(view.timezone)) prose(line);
  const { path, content } = await readNotificationPreferences(view.host.workspace);
  const original = draft ? draft.original : existsSync(path) ? content : undefined;
  const initialValue = draft?.content ?? original ?? defaultNotificationPreferences();
  prose('\nJobber uses these instructions to choose where to send updates. Keep secrets out of this file.');
  // A long document scrolls the prompt title away. Clack handles editing
  // and validation. Keep the keys below the document on every redraw.
  // https://bomb.sh/docs/clack/packages/core/
  say('');
  const edited = await ask(new MultiLinePrompt({
    output, initialValue, showSubmit: true,
    validate: value => value?.trim() || value === initialValue ? undefined : 'Dynamic notifications need instructions.',
    render() {
      if (this.state === 'cancel') return 'Edit cancelled.';
      if (this.state === 'submit') return 'Notification preferences · Return to review';
      const action = this.focused === 'submit' ? 'Enter to return to review · Tab to keep editing' : 'Tab then Enter to return to review';
      return 'Notification preferences\n' + this.userInputWithCursor + '\n' +
        (this.state === 'error' ? this.error + '\n' : '') + action + ' · Save at review';
    },
  }).prompt());
  return edited === initialValue ? draft : { original, content: edited };
}

function phoneSummary({ telegram, linq }, participant, updates) {
  if (linq) return 'Jobber’s line ' + linq.line + ' · Your number ' + participant +
    (linq.chatId ? ' · Direct chat ' + linq.chatId : updates === false ? '' : ' · First text needed');
  return '@' + telegram.username + ' · ' + (telegram.mode === 'poll' ? 'Local polling' : 'HTTPS webhook') + ' · Check private pairing after startup';
}

function showLogin(login) {
  if (login.supported) {
    const registration = login.registered === null ? 'installed · future login permission unknown' :
      login.registered ? 'registered' : 'not registered';
    prose('Start at login  ' + (login.selected ? 'Yes' : 'No') + ' · ' + registration);
    if (login.selected) prose('Login can resume paid work. Save the required connections privately. Login may lack terminal environment variables.');
  } else prose(login.reason + ' ' + login.next);
}

function showMemoryAccess(memory, target) {
  prose('Memory access  ' + target.name + ' · ' + (memory.credential === 'HINDSIGHT_API_LLM_API_KEY' && target.client ? 'separate connection' :
    memory.provider === 'chatgpt' ? 'separate sign-in and plan permission' : target.access));
  if (target.instructions) prose(target.instructions);
}

async function showReview(review, { notificationPreferences: draft, channel, checked, participants }) {
  const { main, quick, deep } = review.models;
  function model(choice) {
    if (!choice) return 'Unavailable';
    const reasoning = choice.reasoning === 'provider-default' ? 'default reasoning' : choice.reasoning + ' reasoning';
    return choice.provider + ' / ' + choice.model + ' (' +
      [reasoning, choice.speed, choice.modelContextWindowTokens && choice.modelContextWindowTokens + ' tokens'].filter(Boolean).join(', ') + ')';
  }
  section('Unsaved review');
  prose('Model          ' + model(main));
  if (quick !== main) prose('Quick review   ' + model(quick));
  if (deep !== main) prose('Deep review    ' + model(deep));
  showModelIssues(review.modelReadiness);
  const { memory, services } = review;
  if (services.managed) {
    const model = memory.provider === 'llamacpp' ? 'GGUF file' : memoryModelLabel(memory.model) ?? 'provider default';
    prose('Memory         Local Hindsight (CPU) · ' + [memory.provider, model].filter(Boolean).join(' / '));
  } else field('Memory         External Hindsight · ', memory.origin);
  const target = memoryProviders[memory.route] ?? memoryProviders[memory.provider];
  if (services.managed && target) {
    showMemoryAccess(memory, target);
  }
  if (services.builtin?.message) prose(services.builtin.message);
  if (services.managed && !services.hindsightInstalled && !memory.chatgpt && memory.provider !== 'llamacpp')
    prose('               Setup will check memory access after installation and ask for any missing key.');
  if (memory.provider !== 'llamacpp' && services.managed && memory.model && !services.hindsightInstalled) prose('Install Hindsight before browsing memory models.');
  if (memory.missing?.length) prose('Memory needs ' + memory.missing.join(', ') + '.');
  if (memory.chatgpt && !memory.chatgptRequired)
    prose('Other configured providers may handle memory and charge separately.');
  say('');
  showLogin(review.login);
  say('');
  say('Time zone      ' + review.timezone);
  say(lastHeartbeat(review));
  say('');
  const preferences = await readNotificationPreferences(review.host.workspace);
  if (draft) say('Notifications  Save edited instructions');
  else if (preferences.available) prose('Notifications  Keep your saved preferences');
  else if (existsSync(preferences.path)) field('This file is blank. Add guidance before creating a heartbeat. ', preferences.path);
  else prose('Notifications  Prefer mobile chats, adjusted for urgency and your instructions.');
  prose('               Read or edit instructions under Change settings.');
  say('');
  if (!review.terminalUpdates) say('Terminal chat available · updates off');
  for (const item of review.connections) {
    let note;
    if (checked?.has(item.id)) note = phoneSummary(checked.get(item.id), participants?.get(item.id), item.updates);
    else if (item.deferred && ['telegram', 'linq'].includes(item.channel)) note = item.mode || item.listenerMode ? 'Keep saved connection · repair later' : 'Set up later';
    else if (item.channel === 'terminal') note = 'Updates enabled for authenticated chats';
    else if (item.channel === 'telegram') {
      const mode = item.mode === 'poll' ? 'Local polling' : 'HTTPS webhook';
      note = item.mode ? mode + ' · Check pairing after startup' : 'Setup pending';
    } else if (item.channel === 'linq') {
      note = item.conversation;
    } else note = 'Check registration in your assistant';
    prose('Connection     ' + item.id + ' · ' + note + (item.updates === false ? ' · Updates off' : ''));
  }
  if (review.connections.some(item => item.conversation === 'setup needed' &&
      !channel.includes(item.id) && !item.deferred && !review.repairing.includes(item.id)))
    prose('Use Change settings → Repair a saved connection to finish an earlier setup.');
  for (const item of review.destinations)
    say([item.connectionId, item.kind, item.destination_ref, item.delivery, item.next].filter(Boolean).join('  '));
  if (review.removing.length) say('Remove on save  ' + review.removing.join(', '));
  if (review.repairing.length) say('Repair  ' + review.repairing.join(', '));
  const channels = new Set(review.connections.map(item => item.channel));
  if (channels.has('mcp') || channels.has('a2a')) {
    say('');
    for (const notice of assistantNotices) prose(notice);
  }
  const overrides = ['JOBBER_TIMEZONE', 'JOBBER_HINDSIGHT_MODE', 'HINDSIGHT_API_URL', 'HINDSIGHT_API_LLM_PROVIDER']
    .filter(name => process.env[name]);
  if (overrides.length) prose('Set outside setup  ' + overrides.join(', '));
  for (const line of review.notices) say(line);
  if (review.downloads.length) prose('Downloads      ' + review.downloads.join(', '));
  for (const tool of review.software) prose(tool.label + ' · ' + tool.features.map(item => item.label).join(', '));
  if (services.torchBackend) prose('Allow several GB for local memory. Review sizes before downloading.');
  if (services.issue) say(services.issue);
  prose('\nKeys are stored in plaintext in your private .env. Models receive prompts and tool context.');
  prose('Hindsight can send conversations and job evidence to its model provider.');
  prose('Search criteria go to agent-data.');
  if (channels.has('linq') || channels.has('telegram')) prose('Messaging services handle contacts and messages.');
  prose('Providers can charge for use, including quiet checks.');
}

// A saved single run is already local. Only convert the live cron preview.
// See scheduling/DAILY-WAKE-UP.md#timing-status-and-cost.
function heartbeatSummary(status, timing, nextRun) {
  const state = status === 'inactive' ? 'paused' : status;
  if (!timing) return state;
  const timeZone = timing.timezone ?? 'UTC';
  const cadence = timing.cron === '0 */4 * * *' ? 'every four hours' : timing.cron ?? timing.at;
  if (!nextRun) return state + ' · ' + cadence + ' (' + timeZone + ')';
  const local = new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
  return state + ' · ' + cadence + '\nNext run   ' + local.format(new Date(nextRun)) + ' ' + timeZone + ' (scheduled)';
}

function lastHeartbeat(view) {
  if (!view.lastHeartbeat) return view.previousLaunch
    ? 'Heartbeat timing unavailable. Check the schedule after startup.'
    : 'New heartbeat every four hours in ' + view.timezone + '.';
  const { status, timing } = view.lastHeartbeat;
  return 'Heartbeat at last startup  ' + heartbeatSummary(status, timing) + '. Check live status for later changes.';
}

// Keep the full summary behind Review. Installation can be approved before
// the installed Hindsight package can tell us which model would run.
function showDecision(view, edits, lists, sharedProvider, visiting) {
  const { memory, services, models, downloads, nextAction } = view;
  // A plain start needs no recap. Keep the preview of changes when
  // installation, a settings update or a restart still needs approval.
  const readyToStart = nextAction === 'start';
  say('');
  if (downloads.length) prose('Software to install  ' + downloads.join(', '));
  if (services.installBeforeSave) prose('Your previous memory settings stay in place until installation succeeds. Cancel to skip the download.');
  if (services.issue) say(services.issue);
  if (services.builtin?.message) prose(services.builtin.message);
  if (services.torchBackend) prose('Allow several GB for CPU memory. See technical details for estimates.');
  else if (downloads.length) for (const line of services.guidance) if (line.startsWith('The pg0 package alone')) prose(line);
  if (downloads.length) say('');
  if (!readyToStart && Object.values(view.credentials).includes('entered')) prose('Jobber saves keys in plaintext in your private .env.');
  if (edits.notificationPreferences) say('Save edited instructions');
  if (!view.terminalUpdates) say('Terminal chat available · updates off');
  for (const item of view.connections) if (item.channel !== 'terminal') {
    const checked = edits.checked?.get(item.id);
    if (readyToStart && !checked && !item.deferred) continue;
    const summary = checked ? phoneSummary(checked, edits.participants?.get(item.id), item.updates) :
      item.deferred ? 'Set up later' : item.conversation !== 'setup needed' ? item.conversation :
      visiting.has(item.id) ? 'Next after startup' : 'Setup pending';
    prose('Connection     ' + item.id + ' · ' + summary + (item.updates === false ? ' · Updates off' : ''));
  }
  if (view.runtime === 'stopped' && view.connections.some(item =>
      ['mcp', 'a2a'].includes(item.channel) && !visiting.has(item.id) && !edits.channel.includes(item.id)))
    prose('Resume a saved assistant under Change settings → Repair a saved connection.');
  if (view.repairing.length) say('Repair  ' + view.repairing.join(', '));
  if (view.removing.length) say('Remove on save  ' + view.removing.join(', '));
  for (const line of view.notices) say(line);
  if (!readyToStart) prose('Chat           ' + models.main.provider + ' / ' + models.main.model);
  const chat = providers[models.main.provider];
  if (chat?.optionalKey && chat.base) field('Chat server    ', URL.parse(serverURL(chat))?.origin ?? 'address needed');
  if (!readyToStart || sharedProvider) {
    if (!services.managed) field('Memory         External Hindsight · ', memory.origin);
    else if (sharedProvider) prose('Memory         ' + sharedProvider.name + ' (unchanged)' + (memory.model ? ' · ' + memoryModelLabel(memory.model) : ''));
    else prose('Memory         Local Hindsight (CPU) · ' + memory.provider +
      (memory.provider === 'llamacpp' ? ' / GGUF file' : memory.model ? ' / ' + memoryModelLabel(memory.model) : ''));
  }
  const target = memoryProviders[memory.route] ?? memoryProviders[memory.provider];
  if (services.managed && target) {
    if (target.optionalKey && target.base)
      field('Memory server  ', URL.parse(serverURL(target, memory.credential))?.origin ?? 'address needed');
    if (!readyToStart) showMemoryAccess(memory, target);
    if (memory.provider !== 'gateway' && memory.provider !== 'llamacpp' && !memory.custom && memory.model) {
      const creator = lists.matching(memory.route, memory.credential)?.models.find(row => row.id === memory.model)?.creator;
      if (creator) say('Memory creator ' + creator);
    }
  }
  if (models.main.provider === 'gateway' || memory.provider === 'gateway') {
    const catalog = lists.matching('gateway', providerKeys.gateway);
    const creator = id => catalog?.models.find(row => row.id === id)?.creator ?? 'unverified';
    if (models.main.provider === 'gateway') prose('Chat creator   ' + creator(models.main.model) + ' · billed via Vercel AI Gateway');
    if (memory.provider === 'gateway' && memory.model)
      prose('Memory creator ' + creator(memory.model) + ' · billed via Vercel AI Gateway');
  }
  if (!readyToStart) {
    say('');
    showLogin(view.login);
  }
  if (nextAction === 'install') {
    prose(memory.provider === 'llamacpp' ? 'After installation, review your settings and choose whether to start Jobber.' :
      'After installation, choose the memory model and whether to start Jobber.');
    return 'Install software';
  }
  if (nextAction === 'input' || nextAction === 'review') return 'Setup';
  if (view.runtime !== 'stopped') return 'Change settings';
  return 'Save and start';
}

function unfinished(result) {
  if (result.status === 'stop-required') return { status: 'incomplete',
    next: 'Check live status privately. Stop Jobber before changing settings or rebuilding.\n' + ownerCommand(home, 'status') };
  const reason = result.services.issue ?? (result.missing.length ? 'Missing inputs · ' + result.missing.join(', ')
    : 'Review remaining software and sign-in requirements.');
  return paused(reason, 'incomplete');
}

function paused(reason, status = 'cancelled') {
  return { status, next: reason + ' Setup did not start Jobber. Resume privately with\n' + ownerCommand(home) };
}

// A fresh status after an approved launch and an explicit return to a running
// installation share this handoff. Review alone never contacts services.
async function finishRunning(result, check, inputs, configurePhone, selected, approvals, firstStart = false) {
  if (result.runtime === 'starting') return result;
  const { live, modelReadiness } = result;
  say('');
  prose(result.runtime === 'ready' ? '✓ Jobber is running.' : 'Jobber could not confirm all services. Some work may still be running.');
  if (result.login?.registered) prose('Login startup is registered. To turn it off, choose Change startup at login in setup.');
  else if (result.login?.installed && result.login.loaded && result.login.active && result.login.registered === null)
    prose('The login service is running. Check future login permission in System Settings. To turn it off, choose Change startup at login in setup.');
  else if (result.login?.selected) prose('Login startup is unverified. Check your user service manager and reopen setup.');
  const health = ok => ok ? 'ready' : 'unverified';
  if (result.runtime !== 'ready') prose('Eve ' + health(live.eve) + ' · Hindsight ' + health(live.hindsight) +
    ' · PostgreSQL ' + health(live.postgres) + ' · Scheduler ' + health(live.scheduler));
  if (result.heartbeatVerified && !live.missingPreferences)
    say('\nHeartbeat  ' + heartbeatSummary(live.heartbeat, live.timing, live.nextRun));
  if (live.missingCredential) prose('Restore the private connection.json used to launch Jobber.');
  else if (!result.heartbeatVerified && !live.missingPreferences) say(scheduleWarning);
  if (live.missingPreferences) prose('Heartbeat not created. Restore notification-preferences.md and restart Jobber.');
  if (live.pendingBuild) prose('The running build has pending changes. Stop Jobber before rebuilding.');
  showModelIssues(modelReadiness);
  for (const item of result.connections) if (item.channel !== 'terminal') prose(connectionSummary(item));
  if (result.status !== 'ready' || modelReadiness?.main.status === 'blocked')
    return { status: 'incomplete', next: 'Inspect status privately before stopping or retrying.\n' + ownerCommand(home, 'status') };
  const invited = new Set();
  try { result = await guideConnections(result, check, selected, { inputs, approvals, invited, configurePhone }); }
  catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: 'Jobber remains running. Resume connections privately with\n' + ownerCommand(home) };
  }
  if (result.runtime === 'starting') return result;
  if (result.status !== 'ready' || result.modelReadiness?.main.status === 'blocked')
    return { status: 'incomplete', next: 'Jobber readiness changed. Check status before continuing.\n' + ownerCommand(home, 'status') };
  say('\nCheck status from your shell with\n' + ownerCommand(home, 'status'));
  say('\nStop background work with\n' + ownerCommand(home, 'stop'));
  const extras = result.connections.filter(item => item.channel !== 'terminal');
  const resume = 'Reopen setup and choose the live check to return without restarting.\n' + ownerCommand(home);
  if (invited.size) {
    say('');
    say(resume);
    const apps = new Intl.ListFormat('en', { type: 'disjunction' }).format(invited);
    return { status: 'ready', next: 'Open a new ' + apps + ' session and paste this message.\n\n' +
      "  I'd like to start looking for jobs with Jobber. Help me get started." };
  }
  if (extras.length) {
    const target = extras.find(item => item.id === result.lastConnection) ?? extras[0];
    const phone = target.channel === 'linq' || target.channel === 'telegram';
    if (phone && finished(target, result.live)) {
      say('');
      say(resume);
      const chat = target.channel === 'telegram' ? 'your paired private Telegram chat' : 'your direct Linq chat';
      return { status: 'ready', next: 'Start a conversation in ' + chat + ' (' + target.id + ').' };
    }
    const name = phone ? phoneHeading(target.id) :
      'Finish connecting ' + (clients[target.app] ?? target.channel.toUpperCase() + ' app');
    return { status: 'ready', next: name + ' when you’re ready.\n' + resume +
      '\nUnder Finish a connection, choose ' + target.id + '.' };
  }
  const connect = ownerCommand(home, 'connect');
  if (!canOpenTerminal()) return { status: 'ready',
    next: 'Open a new chat in a fresh terminal without redirecting input or output.\n' + connect };
  const fresh = 'Open a new chat with\n' + connect;
  if (!firstStart || live.alreadyRunning) return { status: 'ready', next: fresh };
  say('');
  say(result.terminalUpdates ? 'This conversation can receive updates.' : 'Terminal updates are off.');
  prose('Keep your resume command private. Use /exit to leave Jobber running.');
  say('\nTell Jobber what kind of work you’re looking for.');
  return { status: 'ready', next: openTerminal()
    ? 'Jobber remains running. Keep your resume command private.\n' + fresh
    : 'Setup saved. Chat closed unexpectedly. If you received a session ID, use its resume command.\n' + fresh };
}

export async function wizard({ inputs, runtime, needsChecklist, check, review, prepare, start }) {
  let saved = readSettingsFile();
  const deferredPhones = new Set();
  const edits = { connectionSource: saved, deferredPhones, channel: [] };
  let main = saved.models?.main;
  let explainedKeys = false;
  let prepared = false;
  let memoryPermission;
  async function loginChoice() {
    edits.login = await ask(approve('Start Jobber when you log in? [Y/n]', true)) ? 'yes' : 'no';
  }
  async function key(name, replace = false) {
    if (replace) {
      // Show the impact before prompting for a replacement or contacting
      // the account. Keep unrelated saved keys and review overrides intact.
      const memory = generationProvider();
      const mode = process.env.JOBBER_HINDSIGHT_MODE ?? edits.memory ?? saved.hindsight?.mode;
      if (mode !== 'external' && memory && memoryConnection(memory).credential === name &&
          [main, saved.models?.main, saved.models?.quick, saved.models?.deep].some(role => role && providerKeys[role.provider] === name))
        prose('Replacing ' + name + ' changes managed memory and every chat, scheduled task and review using this key. Escape cancels without saving.');
      lists.invalidate(name);
    }
    const service = name === 'AGENT_DATA_API_KEY' ? 'agent-data' : Object.values(providers)
      .find(route => route.key === name || route.cloud && route.key && memoryField(route.key) === name)?.name;
    if (service) {
      return accountKey(inputs, name, service, replace);
    }
    if (!replace && privateInput(name)?.trim()) return true;
    if (!explainedKeys) {
      prose(privateEntry);
      explainedKeys = true;
    }
    const address = name === 'HINDSIGHT_API_KEY' ? previewSettings(setupCandidate(saved, main, edits)).values.hindsight.url : undefined;
    if (!await inputs.collect(name, { replace, address })) throw cancel;
    return true;
  }
  // Reuse a decision only within this visit and for the same actual destination.
  // Keep private paths out of the review and out of persistent approvals.
  const acceptedEndpoints = new Map();
  async function confirmEndpoints(view) {
    const pending = new Map();
    for (const name of view.endpoints) {
      const target = name === 'HINDSIGHT_API_URL' ? previewSettings(setupCandidate(saved, main, edits)).values.hindsight.url :
        name === 'the new Hindsight provider' ? view.memory.provider :
        name === 'HINDSIGHT_API_LLM_MODEL' ? view.memory.model : privateInput(name);
      if (!acceptedEndpoints.has(name) || acceptedEndpoints.get(name) !== target) pending.set(name, target);
    }
    if (!pending.size) return true;
    prose('Check these destinations privately before sending data or credentials. ' + [...pending.keys()].join(', '));
    if (!await ask(approve('Approve these destinations for this setup?'))) return false;
    for (const [name, target] of pending) acceptedEndpoints.set(name, target);
    return true;
  }
  const lists = modelLists();
  let metadata;
  let resolveMemory = false;
  let suggested = true;
  // Use the same confirmed connection for the catalog and the eventual
  // selection. Remote grants and optional server keys have separate owners.
  async function browseKey(name, replace = false) {
    if (!replace && ['file', 'entered'].includes(inputs.source(name))) return;
    const restore = inputs.undoConnection([name]);
    await key(name, replace);
    return () => {
      restore();
      lists.invalidate(name);
    };
  }
  async function prepareAccess(route, { memory, edit } = {}) {
    if (route.cloud) {
      const previous = saved.hindsight?.mode === 'external' || independent ? undefined : memoryProviders[saved.hindsight?.provider];
      return editCloud(route, { inputs, key, memory, chat: providers[main?.provider], existing: previous, lists });
    }
    if (route.optionalKey && route.base) {
      const chatUses = [main, saved.models?.deep, saved.models?.quick].some(choice => choice?.provider === route.id);
      const shared = !memory && route.memory && saved.hindsight?.provider === route.memory &&
        (process.env.JOBBER_HINDSIGHT_MODE ?? edits.memory ?? saved.hindsight.mode) === 'managed' &&
        generationProvider() === route.memory && memoryConnection(route.memory).credential === route.key;
      return editServer(route, { inputs, lists, memory, shared, chatUses, edit });
    }
    if (memory?.custom || route.optionalKey || privateEndpoint(route) || route.catalog === 'gateway') return;
    const credential = memory?.credential ?? route.key;
    if (credential) return browseKey(credential);
  }
  async function pickModel() {
    const role = quickSource(saved.models) === 'main' ? 'main' : 'chat';
    const picked = await ask(pickModelChoice(main, { beforeList: browseKey, prepareAccess, lists, role }));
    metadata = picked.metadata;
    const changed = main?.provider !== picked.choice.provider;
    useModel(picked.choice);
    if (changed) {
      const credential = providerKeys[main.provider];
      if (credential && !providers[main.provider].optionalKey && !directKeyIssue(credential) &&
          !['file', 'entered'].includes(inputs.source(credential))) await key(credential);
      if (suggested && !saved.hindsight?.provider && !process.env.HINDSIGHT_API_LLM_PROVIDER) {
        delete edits['memory-model'];
        if (main.provider === 'gateway' && edits.memory === 'managed')
          prose('Select a memory model or look up the installed default in Gateway.');
      }
    }
  }
  function useModel(choice) {
    main = choice;
    delete edits.speed;
    Object.assign(edits, main);
    if (main.modelContextWindowTokens) edits['context-window'] = String(main.modelContextWindowTokens);
    else delete edits['context-window'];
  }
  const botChecks = new Map();
  const lineChecks = new Map();
  function retainSelectedKeys() {
    const keep = new Set();
    for (const [id, checked] of edits.checked ?? []) if (checked.linq) keep.add(linqInputs(id).key);
    for (const name of new Set(['LINQ_API_KEY', ...[...edits.channel, ...edits.repair ?? []]
      .filter(id => id.startsWith('linq')).map(id => linqInputs(id).api)]))
      if (!keep.has(name)) inputs.discard([name]);
    const keys = new Set([...keep].map(name => process.env[name]));
    for (const key of lineChecks.keys()) if (!keys.has(key)) lineChecks.delete(key);
  }
  function discardPhone(id) {
    edits.checked?.delete(id);
    deferredPhones.delete(id);
    if (id.startsWith('linq')) {
      edits.participants?.delete(id);
      if (id !== 'linq') inputs.discard([linqInputs(id).api]);
      retainSelectedKeys();
    }
    if (id.startsWith('telegram')) {
      inputs.discard(telegramKeys(id, 'webhook'));
      botChecks.delete(id);
    }
    edits.repair = edits.repair?.filter(other => other !== id);
  }
  async function editPhone(id) {
    if (!/^(linq|telegram)(:|$)/.test(id)) return;
    const config = connectionChanges(saved, edits);
    const entry = config.connections.find(item => item.id === id);
    let result;
    if (entry.channel === 'telegram') {
      if (!botChecks.has(id)) botChecks.set(id, {});
      result = await setupBot(entry, config.connections, inputs, botChecks.get(id),
        saved.connections?.find(item => item.id === id));
    } else {
      const line = await prepareLinqSetup(id, { config, accounts: lineChecks, inputs, interactive: true });
      result = line.checked;
      if (result) (edits.participants ??= new Map()).set(id, line.participant);
      else if (line.next !== 'Set up later') {
        say(line.next);
        if (await chooseExplicit('Linq', [['retry', 'Retry'], ['later', 'Finish later']]) === 'retry') return editPhone(id);
      }
    }
    if (!result) {
      discardPhone(id);
      deferredPhones.add(id);
      say('\nFinish ' + (entry.channel === 'linq' ? 'Linq' : 'Telegram') + ' setup later.');
      return;
    }
    deferredPhones.delete(id);
    (edits.checked ??= new Map()).set(id, result);
    if (result.linq) retainSelectedKeys();
    if (!edits.channel.includes(id) && !edits.repair?.includes(id)) (edits.repair ??= []).push(id);
  }
  function retainSelectedLines() {
    const lines = new Set(selectedConnections(saved, edits).filter(item => item.channel === 'linq').map(item => item.id));
    if (!lines.size) delete edits.feature;
    for (const option of ['withdraw-updates', 'restore-updates'])
      if (edits[option]) edits[option] = edits[option].filter(id => lines.has(id));
  }
  async function pickChannel(first = false) {
    const selected = await additions(saved, edits, first);
    const previous = edits.channel;
    edits.channel = selected;
    for (const id of previous) if (!selected.includes(id)) discardPhone(id);
    // A single checklist edit can drop a draft line and add a phone.
    // editPhone validates the whole selection before asking for its details.
    if (!first) retainSelectedLines();
    // A verified receiver gets the next launch. Save later account names
    // as intent only. The live handoff will visit each in the same order.
    for (const id of selected) {
      if (id === 'terminal' || deferredPhones.has(id)) continue;
      const assistant = edits.assistants.get(id);
      if (assistant?.deferred) continue;
      if (assistant) {
        if (automatic(assistant.app) && assistant.skill === undefined)
          edits.assistants.set(id, await chooseClient(launchShell, assistant));
        if (edits.assistants.get(id).deferred) continue;
      } else if (!edits.checked?.has(id)) await editPhone(id);
      if (!deferredPhones.has(id)) break;
    }
  }
  // The previous save retained later IDs without granting access. Only
  // the current account can supply new inputs or trigger a second launch.
  async function configurePhone(id) {
    saved = readSettingsFile();
    main = saved.models.main;
    for (const name of Object.keys(edits)) delete edits[name];
    Object.assign(edits, { connectionSource: saved, channel: [], deferredPhones });
    await editPhone(id);
    if (deferredPhones.has(id)) return;
    const view = await review(edits);
    const checked = edits.checked.get(id);
    prose(id + ' · ' + phoneSummary(checked, edits.participants?.get(id), checked.updates));
    for (const notice of view.notices) prose(notice);
    const restart = view.nextAction === 'restart-jobber';
    if (restart) prose('Other chats, managed memory and scheduled work pause during the restart.');
    if (view.downloads.length) prose('Software to install before restart   ' + view.downloads.join(', '));
    const possible = restart || view.nextAction === 'save';
    if (!possible) say(view.next);
    for (;;) {
      const choice = await chooseExplicit(phoneHeading(id), [
        ...(possible ? [['apply', restart ? 'Save and restart Jobber' : 'Save and check this account']] : []),
        ['later', 'Finish later'],
      ]);
      if (choice === 'later') {
        discardPhone(id);
        prose('Finish setup later. The saved receiver and running services are unchanged.');
        return;
      }
      if (await confirmEndpoints(view)) break;
    }
    const result = await prepare({ ...edits, approved: view, restart: view.restart, 'accept-endpoints': true });
    if (result.status === 'saved') return check();
    if (!result.live) {
      say(result.next);
      return { ...result, status: 'incomplete' };
    }
    return result;
  }
  async function timeZone() {
    edits.timezone = await ask(text({ output, message: 'IANA time zone', initialValue: edits.timezone ?? saved.scheduling?.timezone ?? defaults().scheduling.timezone,
      validate(value) {
        try { new Intl.DateTimeFormat('en', { timeZone: value }); }
        catch { return 'Enter an IANA zone such as America/New_York.'; }
      },
    }));
  }
  const independent = process.env.HINDSIGHT_API_LLM_API_KEY !== undefined || process.env.HINDSIGHT_API_LLM_BASE_URL;
  const generationProvider = () => process.env.HINDSIGHT_API_LLM_PROVIDER ?? edits['memory-provider'] ??
    saved.hindsight?.provider ?? (independent && memoryProviders[memoryProvider(main?.provider)]?.hindsight === 'openai' &&
      main?.provider !== 'openai' ? undefined : memoryProvider(main?.provider));
  let draftProvider;
  async function bindMemoryDraft() {
    const mode = process.env.JOBBER_HINDSIGHT_MODE ?? edits.memory ?? saved.hindsight?.mode;
    const provider = mode === 'external' ? undefined : generationProvider();
    if (draftProvider === provider) return;
    // A single private input name can represent different accounts. Drop
    // only its unsaved value before inspecting or browsing the new route.
    const dedicated = 'HINDSIGHT_API_LLM_API_KEY';
    if (mode === 'external' || draftProvider === 'llamacpp') inputs.discard([modelPath]);
    if (draftProvider) inputs.discard([dedicated, 'HINDSIGHT_API_LLM_BASE_URL']);
    lists.invalidate(dedicated);
    draftProvider = provider;
    // Ask on selection, before Hindsight can inherit a direct shell key.
    // Reopening an existing environment-only setup is still read-only.
    if (provider && edits.memory === 'managed' && (provider !== saved.hindsight?.provider || saved.hindsight?.mode === 'external')) {
      const target = memoryProviders[provider];
      const connection = memoryConnection(provider);
      if (target && !independent && (target.required.length || target.optionalKey))
        await prepareAccess(target, { memory: connection, lists });
      // Cloud access owns its scoped key and may have changed the grant.
      if (target?.cloud) return;
      const { credential } = connection;
      if (credential && !target?.optionalKey && credential === target?.key && inputs.source(credential) === 'environment' &&
          privateInput(credential)?.trim()) await key(credential);
    }
  }
  async function chooseGGUF() {
    for (;;) {
      const cached = existsSync(cachedFile);
      const previous = privateInput(modelPath);
      const choice = await chooseExplicit('Built-in memory model', [
        ['file', 'Use an existing GGUF file'],
        ...(previous && previous !== cachedFile ? [['keep', 'Keep the configured GGUF file']] : []),
        cached ? ['cache', 'Use cached ' + defaultFile] :
          ['check', 'Check download size on Hugging Face for ' + defaultFile],
        ['back', 'Back to memory settings'],
      ]);
      if (choice === 'back') return false;
      if (choice === 'check') {
        const bytes = await channelCheck('Checking the default GGUF size', signal => defaultBytes(signal).catch(() => undefined));
        if (!bytes) {
          prose('Cannot confirm the current download size. Check your network, HF_ENDPOINT and HF_HUB_OFFLINE, then retry or use your own file.');
          continue;
        }
        prose('\nHindsight will download ' + defaultFile + ' from ' + defaultRepo + ' on Hugging Face.');
        prose((bytes / 1e9).toFixed(2) + ' GB · ' + bytes + ' bytes · at first use for memory generation, possibly during background work.');
        prose('Hindsight stores it in ~/.hindsight/models and reuses it while present.');
        say('');
        if (!await ask(approve('Allow this first-use download?'))) continue;
        inputs.stage({ [modelPath]: '' });
        return true;
      }
      const value = choice === 'cache' ? cachedFile : choice === 'keep' ? previous :
        await ask(password({ output, message: 'GGUF file path (masked). Use an absolute path or ~/…',
          validate: path => path?.startsWith('/') || path?.startsWith('~/') ? undefined : 'Enter an absolute path or ~/…' }));
      const path = ggufPath(value);
      const issue = fileIssue(path);
      if (issue) {
        say(issue);
        continue;
      }
      inputs.stage({ [modelPath]: path });
      return true;
    }
  }
  const externalAddress = process.env.HINDSIGHT_API_URL && !supportsManagedAddress(URL.parse(process.env.HINDSIGHT_API_URL));
  async function memory(initialSetup = false) {
    const configured = process.env.HINDSIGHT_API_LLM_PROVIDER ?? saved.hindsight?.provider;
    const mode = process.env.JOBBER_HINDSIGHT_MODE;
    const initial = edits.memory ?? mode ?? saved.hindsight?.mode;
    const current = generationProvider();
    const connection = current && memoryConnection(current);
    const target = current && (memoryProviders[connection.route] ?? memoryProviders[current]);
    const label = target?.name ?? current;
    const candidate = { ...saved, hindsight: { ...saved.hindsight, mode: 'external' } };
    const plan = mode !== 'external' && !externalAddress &&
      servicePlan({ ...previewSettings(candidate).values.hindsight, mode: 'managed', provider: current });
    const problem = externalAddress ? 'Change or unset HINDSIGHT_API_URL to run Hindsight locally.' : plan?.memoryIssue;
    const local = mode !== 'external' && !problem;
    const needsInstall = local && plan.install.length > 0;
    const changeable = local && !(independent && configured) && !process.env.HINDSIGHT_API_LLM_PROVIDER;
    section('Memory');
    prose('Jobber uses Hindsight to remember your preferences and past searches.');
    if (problem && mode !== 'external') say('\n' + problem);
    if (problem && mode === 'managed') throw new Error('Change JOBBER_HINDSIGHT_MODE to use an existing service.');
    if (local) {
      if (needsInstall) {
        prose('\nLocal installation needs several GB of disk space.\nRetrieval uses CPU by default.');
        say('\n  Software to install');
        for (const item of plan.install) say('  • ' + item);
      }
      if (current) {
        const dedicated = connection.credential === 'HINDSIGHT_API_LLM_API_KEY';
        say('');
        if (target?.instructions) prose(target.instructions);
        if (plan.builtin) {
          if (current !== 'llamacpp') prose('A memory operation also uses built-in llama.cpp.');
          if (plan.issue || plan.builtin.message) say(plan.issue ?? plan.builtin.message);
        }
        if (current !== 'llamacpp') prose('Local memory sends conversation details and job evidence to ' + label +
          (dedicated ? ' using its own connection.' : current === 'chatgpt' ? '.' : ' for generation.') + '\nUsage can cost money.');
        if (current === 'chatgpt' && needsInstall) prose('Hindsight needs its own permission to use your ChatGPT plan.');
        if (current === 'gateway') prose('Jobber will look up the installed default in the public Gateway catalog.');
      }
    }
    const localLabel = !current ? 'Choose a local memory provider' : initialSetup && needsInstall
      ? 'Save settings and install Hindsight locally' : 'Use local Hindsight' + (label ? ' with ' + label : '');
    let service;
    for (;;) {
      service = await ask(choiceList('Memory service', [
        ...(local ? [['managed', localLabel]] : []),
        ...(mode === 'managed' ? [] : [['external', 'Use an existing Hindsight service']]),
        ...(plan?.builtin ? [['gguf', 'Change GGUF file or download choice']] : []),
        ...(current && changeable ? [['change', 'Change memory settings']] : []),
        ...(local ? [['details', 'View installation details']] : []),
        ...(local && initialSetup && current ? [['defer', 'Save and finish later']] : []),
      ], { output, focus: local ? initial : 'external' }));
      if (service !== 'details') break;
      say('');
      for (const line of plan.guidance) prose(line);
    }
    if (service === 'gguf') {
      await chooseGGUF();
      return memory(initialSetup);
    }
    if (service === 'external') {
      edits.memory = 'external';
      delete edits['memory-model'];
      delete edits['memory-provider'];
      resolveMemory = false;
      if (process.env.HINDSIGHT_API_URL) {
        prose('Using HINDSIGHT_API_URL. Change this setting at its source to use another service.');
        return;
      }
      const previous = edits['memory-url'] ?? saved.hindsight?.url ?? defaults().hindsight.url;
      // The path may be private. Show only the origin in review.
      // https://bomb.sh/docs/clack/packages/prompts/#password-input
      // https://nodejs.org/api/url.html#urlparseinput-base
      say('');
      edits['memory-url'] = await ask(password({ output, clearOnError: true,
        message: 'Hindsight API URL without credentials (masked). Enter keeps ' + new URL(previous).origin + ' and its current path.',
        validate: value => hindsightAddressIssue(URL.parse(value || previous)),
      })) || previous;
      return;
    }
    // An uncommitted suggestion follows chat. Saved and deliberate choices
    // stay independent, including after a later change to the chat account.
    if (current && (service === 'managed' || service === 'defer')) {
      if (plan.builtin && plan.issue) {
        if (plan.issue === plan.builtin.issue) await chooseGGUF();
        else say(plan.issue);
        return memory(initialSetup);
      }
      edits.memory = 'managed';
      delete edits['memory-url'];
      resolveMemory = true;
      return service;
    }
    let provider = await ask(pickProvider({ memory: true, output, current }));
    if (provider === 'back') return memory(initialSetup);
    if (provider === 'other') provider = (await ask(text({ output, message: 'Exact Hindsight provider name',
      validate: value => value?.trim() ? undefined : 'Enter a provider name.' }))).trim();
    if (provider.toLowerCase() === 'llamacpp') {
      provider = 'llamacpp';
      if (!await chooseGGUF()) return memory(initialSetup);
    }
    edits.memory = 'managed';
    delete edits['memory-url'];
    suggested = false;
    resolveMemory = true;
    if (provider !== current) delete edits['memory-model'];
    if (provider === configured) delete edits['memory-provider'];
    else edits['memory-provider'] = provider;
    if (initialSetup) return memory(true);
  }
  async function changeMemoryModel(view) {
    if (view.memory.provider === 'llamacpp') return chooseGGUF();
    const { hindsight } = previewSettings(setupCandidate(saved, main, edits)).values;
    const shared = view.memory.route === main.provider && !view.memory.custom &&
      view.memory.credential === providerKeys[main.provider] && main.provider !== 'chatgpt';
    const picked = await pickModelChoice(undefined, { lists, beforeList: browseKey, prepareAccess, memory: view.memory,
      suggested: shared ? main.model : undefined,
      memoryList: signal => memoryPlanModels(hindsight.python, signal,
        () => checkMemorySignIn(view, hindsight, { interactive: true, standalone: true, draft: true })) });
    if (!picked) throw cancel;
    if (picked.back) return false;
    suggested = false;
    edits['memory-model'] = picked.choice.model;
    if (!edits['memory-provider'] && !saved.hindsight?.provider) edits['memory-provider'] = view.memory.provider;
    return true;
  }

  // Only a fresh proposal may consume discovery. A complete live list can
  // contradict the installed default. A failed lookup cannot prove absence.
  // A known capability limit can rule out an implicit default but cannot
  // establish membership or access. Keep the existing live-list priority.
  async function resolveGeneration(view) {
    resolveMemory = false;
    const { memory } = view;
    const model = memory.defaultModel ?? memory.model;
    if (memory.requiresModel) return changeMemoryModel(view);
    if (!model) return false;
    if (memory.provider === 'gateway') {
      const match = await findGatewayDefault(lists, memory, say);
      if (!match) return changeMemoryModel(view);
      edits['memory-model'] = match;
      return true;
    }
    const cachedOnly = !memory.defaultModel || Boolean(memory.defaultLimit);
    const { inventory, error } = await memoryInventory(lists, { ...memory, cachedOnly });
    if (inventory) {
      const id = memory.provider === 'vertexai' ? model.replace(/^google\//, '') : model;
      const matches = languageModels(inventory, 'memory', memory).filter(row => row.id === id);
      if (matches.length !== 1) {
        prose('The current list has no unique suitable match for the Hindsight default. Choose a memory model.');
        return changeMemoryModel(view);
      }
    } else if (memory.defaultLimit) {
      prose(memoryModelLabel(model) + ' · ' + memory.defaultLimit + '. Choose a memory model.');
      return changeMemoryModel(view);
    } else if (memory.defaultModel) {
      prose(error ? 'The list could not confirm the Hindsight default. Retry or choose a model.' :
        'Choose a memory model on this connection. The installed client default is unverified.');
      return changeMemoryModel(view);
    }
    if (memory.defaultModel) edits['memory-model'] = model;
    return true;
  }

  async function collectMemoryKey(memory, credentials) {
    prose('\nHindsight needs a key for ' + memory.provider + (memory.model ? ' / ' + memoryModelLabel(memory.model) : '') + '.');
    if (credentialHelp[memory.credential]) showCredentialHelp(memory.credential);
    else say('Use the API key for your memory provider.');
    prose('Enter it privately to save it in .env. Escape keeps earlier choices and pauses setup.');
    say('');
    return credentials.collect(memory.credential);
  }

  function resumeSavedDraft() {
    prepared = true;
    saved = readSettingsFile();
    for (const name of Object.keys(edits)) delete edits[name];
    Object.assign(edits, { connectionSource: saved, channel: [], deferredPhones });
  }
  async function retryMemory(result) {
    say(result.next);
    prose(result.services.installBeforeSave ? 'Previous settings unchanged. Review installation again or choose another memory service.' :
      'Your chat settings are saved. Review installation again or choose another memory service.');
    say('');
    return await choose('Retry or change memory', [['review', 'Review memory settings'], ['pause', 'Finish later']]) === 'review';
  }

  // Save before downloading. The shared writer preserves the absence of
  // an answer to later questions. See docs/managed-memory.md.
  async function initialMemory(change = false) {
    let choice;
    if ((change || !saved.models?.main) && process.env.JOBBER_HINDSIGHT_MODE !== 'external') choice = await memory(true);
    await bindMemoryDraft();
    const inspect = () => review({ ...edits, memoryOnly: true });
    let view = await inspect();
    if (!view.checklistPending) return;
    if (view.services.managed && (view.downloads.length || view.services.builtin?.issue || view.missing.includes('memory-provider')) && !choice) {
      choice = await memory(true);
      await bindMemoryDraft();
      view = await inspect();
    }
    if (!view.services.issue && view.manualInputs.length && view.memory.missing?.length &&
        !process.env.HINDSIGHT_API_LLM_PROVIDER && !independent) {
      say(view.next);
      const next = await choose('Memory access', [['change', 'Change memory service'], ['pause', 'Exit to configure access']]);
      if (next === 'change') return initialMemory(true);
    }
    if (view.services.issue || view.manualInputs.length) return paused(view.services.issue ?? view.next, 'incomplete');
    for (const missing of view.missing) if (Object.hasOwn(view.credentials, missing)) await key(missing);
    if (view.missing.some(name => Object.hasOwn(view.credentials, name))) view = await inspect();
    async function saveMemory(defer) {
      if (!await confirmEndpoints(view)) throw cancel;
      const { channel, ...confirmed } = edits;
      const result = await prepare({ ...confirmed, memoryOnly: true, approved: view,
        defer, 'accept-endpoints': true },
        current => !current.services.installBeforeSave && current.downloads.every(item => view.downloads.includes(item)) || approveDownloads(current), collectMemoryKey);
      if (result.status === 'deferred') return paused('Settings saved.', 'deferred');
      if (result.status === 'memory-paused') return paused('Settings saved. Memory setup paused.');
      if (!['memory-ready', 'memory-model', 'memory-builtin', 'memory-install-failed'].includes(result.status)) return unfinished(result);
      if (!view.services.installBeforeSave || result.status === 'memory-ready') resumeSavedDraft();
      view = result;
    }
    if (view.services.managed && (view.downloads.length || choice === 'defer')) {
      const pending = await saveMemory(choice === 'defer');
      if (pending) return pending;
      if (view.status === 'memory-builtin') return initialMemory(true);
      if (view.status === 'memory-install-failed')
        return await retryMemory(view) ? initialMemory(true) : paused('Memory setup paused.', 'incomplete');
    }
    if (!view.services.managed) {
      prose('\n✓ Existing Hindsight service · Its operator manages memory generation.');
      return;
    }
    say('\n✓ Hindsight installed');
    const configured = previewSettings(setupCandidate(saved, main, edits)).values.hindsight.model;
    const proposed = view.memory.defaultModel ?? view.memory.model;
    if (!configured) {
      if (!await resolveGeneration(view)) return initialMemory(true);
      if (edits['memory-model']) view = await inspect();
    }
    if (view.memory.model) {
      const installed = !configured && proposed === view.memory.model && view.memory.provider !== 'litellmrouter';
      if (view.services.builtin) prose(view.services.builtin.message);
      if (view.memory.provider !== 'llamacpp') prose('  Memory model   ' + memoryModelLabel(view.memory.model) + (installed ? ' (Hindsight default)' : ''));
      prose('  Use Review or change settings to change the memory model.');
      if (!configured && !edits['memory-model']) edits['memory-model'] = view.memory.model;
    }
    if (view.memory.chatgpt) {
      const { hindsight } = previewSettings(setupCandidate(saved, main, edits)).values;
      const pending = await checkMemorySignIn(view, hindsight, { interactive: true, draft: !prepared, deferredSave: true,
        changeable: !process.env.JOBBER_HINDSIGHT_MODE || !process.env.HINDSIGHT_API_LLM_PROVIDER });
      if (pending?.status === 'change') return initialMemory(true);
      if (pending?.status === 'deferred') return saveMemory(true);
      if (pending?.status === 'cancelled') throw cancel;
      if (pending) return paused(pending.next, pending.status);
      const grant = view.memory.authorization;
      if (grant?.signedIn && grant.planUsage) memoryPermission = hindsight.python;
    }
  }
  try {
    if (runtime !== 'stopped') {
      prose('A local record suggests Jobber may already be running. A live check can contact your external Hindsight service with its saved credentials.');
      if (await ask(approve('Check live services and connections without restarting? Choose No for local review.')))
        return finishRunning(check(), check, inputs, configurePhone);
    }
    if (!main) await pickModel();
    if (!saved.scheduling?.timezone && !process.env.JOBBER_TIMEZONE && !defaults().scheduling.timezone) await timeZone();
    const initial = needsChecklist(saved);
    if (initial) {
      const pending = await initialMemory();
      if (pending) return pending;
      await key('AGENT_DATA_API_KEY');
      edits.channel = ['terminal'];
    }
    let checklist = initial;
    let afterInstall;
    let preparedVisits = [];
    let preparedApprovals = [];
    for (;;) {
      await bindMemoryDraft();
      let view = afterInstall ?? await review(edits);
      afterInstall = undefined;
      // A blocked service or same-source requirement can be repaired before
      // collecting any private inputs. Keep the draft editable in the meantime.
      const collect = !view.services.issue && !view.manualInputs.length;
      const needsMemoryAccess = view.services.managed && view.missing.some(name =>
        (name === view.memory.credential && name !== providerKeys[main.provider]) || name.startsWith('HINDSIGHT_API_'));
      if (!edits.memory && needsMemoryAccess && !process.env.JOBBER_HINDSIGHT_MODE) {
        await memory();
        continue;
      }
      const missingKeys = view.missing.filter(name => Object.hasOwn(view.credentials, name));
      if (collect && missingKeys.length) {
        for (const missing of missingKeys) await key(missing, Boolean(privateInput(missing)?.trim()));
        view = await review(edits);
      }
      if (view.missing.includes('memory-provider')) {
        await memory();
        continue;
      }
      if (view.services.managed && view.services.hindsightInstalled &&
          (view.memory.defaultModel || view.memory.requiresModel || resolveMemory)) {
        const configured = previewSettings(setupCandidate(saved, main, edits)).values.hindsight.model;
        resolveMemory = false;
        if (!configured) {
          if (!await resolveGeneration(view)) await memory();
          else if (!edits['memory-model']) edits['memory-model'] = view.memory.model;
          continue;
        }
      }
      const canSave = !view.services.issue && !view.missing.length;
      const askLogin = view.login.supported && view.login.selected === undefined && !view.previousLaunch;
      if (canSave && askLogin) {
        section('Startup preferences');
        await loginChoice();
        if (!checklist) continue;
      } else if (canSave && checklist && !view.login.supported) {
        section('Startup preferences');
        prose(view.login.reason + ' ' + view.login.next);
      }
      if (checklist && canSave) {
        checklist = false;
        await pickChannel(true);
        edits.checklistAnswered = true;
        // No edits since the assessment. An empty checklist keeps the
        // terminal and needs no second Hindsight configuration subprocess.
        if (askLogin || edits.channel.length !== 1 || edits.channel[0] !== 'terminal') continue;
      }
      const old = saved.models?.main?.provider;
      const share = old && old !== main.provider && view.services.managed && !independent &&
        !process.env.HINDSIGHT_API_LLM_PROVIDER && !process.env.HINDSIGHT_API_LLM_MODEL &&
        saved.hindsight?.provider === memoryProvider(old) && view.memory.provider === saved.hindsight.provider &&
        !edits['memory-model'] && !edits['memory-provider'] && memoryProvider(main.provider) &&
        old !== 'chatgpt' && main.provider !== 'chatgpt' &&
        memoryConnection(saved.hindsight.provider).credential === providerKeys[old] &&
        memoryConnection(memoryProvider(main.provider)).credential === providerKeys[main.provider];
      // An install can split this visit in two. Carry the owner's choices
      // across that boundary without treating saved clients as requests.
      const approvals = new Map([...preparedApprovals, ...edits.assistants ?? []]);
      const visiting = new Set([...preparedVisits, ...edits.channel, ...edits.repair ?? []].filter(id =>
        id !== 'terminal' && !edits.remove?.includes(id) && !deferredPhones.has(id) && !approvals.get(id)?.deferred));
      const heading = showDecision(view, edits, lists, share && providers[old], visiting);
      if ((view.missing.length || view.nextAction === 'review') && view.next !== view.services.issue) say(view.next);
      if (view.restart === 'jobber' && edits.checked?.size)
        prose('Other chats, managed memory and scheduled work pause during the restart.');
      if (view.nextAction === 'save' && visiting.size)
        prose('Jobber will keep running. Checking live services can contact your Hindsight service with its saved credentials.');
      const activePhone = view.restart && visitOrder(view.connections).find(item => edits.checked?.has(item.id));
      const installFirst = view.services.installBeforeSave;
      const label = { install: installFirst ? 'Install and save' : 'Save and install',
        'install-start': installFirst ? 'Install, save and start Jobber' : 'Save, install and start Jobber',
        save: visiting.size ? 'Save settings and check live services' : 'Save settings', 'restart-jobber': 'Save and restart Jobber', 'restart-hindsight': 'Save and restart Hindsight',
        start: 'Save and start Jobber' }[view.nextAction];
      const chooseAction = view.memory.defaultModel || (share && main.provider === 'gateway') ? chooseExplicit : choose;
      if (chooseAction === choose && view.nextAction !== 'start') say('');
      let action = await chooseAction(heading, [
        ...(canSave && label ? [['apply', label]] : []),
        ...(share ? [['share', 'Use ' + providers[main.provider].name + ' for memory too' +
          (main.provider === 'gateway' ? ' · look up public default' : '')]] : []),
        ...(view.memory.defaultModel ? [['lookup', 'Look up the installed default in ' + memoryProviders[view.memory.provider].name], ['memory-model', 'Choose a memory model']] : []),
        ['change', 'Review or change settings'],
        ...(activePhone ? [['defer-phone', phoneHeading(activePhone.id) + ' later']] : []),
        ...(canSave && label && view.runtime === 'stopped' ? [['defer', installFirst ? 'Install and save without starting' : 'Save and finish later']] : []),
        ['details', 'View technical details'], ['cancel', 'Cancel without saving'],
      ]);
      if (action === 'defer-phone') {
        discardPhone(activePhone.id);
        deferredPhones.add(activePhone.id);
        prose('Jobber is still running. Save the account name to finish later.');
        continue;
      }
      if (action === 'lookup') resolveMemory = true;
      if (action === 'share') {
        suggested = false;
        edits['memory-provider'] = memoryProvider(main.provider);
        resolveMemory = true;
      }
      if (action === 'details') {
        showDetails(view);
        say('');
        await choose('Technical details', [['back', 'Back to review']]);
        continue;
      }
      if (action === 'change') {
        await showReview(view, edits);
        say('');
        action = await choose('Change settings', [
        ['model', 'Change provider or model'], ['tune', 'Reasoning and model options'],
        ['channel', 'Change connections'], ['keys', 'Change a private credential'],
        ...(view.connections.some(item => item.channel === 'linq') ? [['features', 'Choose additional software for Linq']] : []),
        ...(view.connections.some(item => ['telegram', 'linq'].includes(item.channel)) ||
          view.connections.some(item => item.channel !== 'terminal' && !edits.channel.includes(item.id))
          ? [['repair', 'Repair a saved connection or edit an account']] : []),
        ...(selectedConnections(saved).some(item => item.channel !== 'terminal') ? [['remove', 'Remove a saved connection or undo removal']] : []),
        ...(view.connections.some(item => item.channel === 'linq') || view.destinations.some(item => item.kind !== 'linq') ||
          edits['remove-destination']?.length ? [['withdraw', 'Manage update destinations']] : []),
        ['memory', 'Change memory service'],
        ...(view.login.supported || view.login.selected ? [['login', 'Change startup at login']] : []),
        ...(view.services.hindsightInstalled && view.memory.model && view.memory.provider !== 'litellmrouter' && !process.env.HINDSIGHT_API_LLM_MODEL ? [['memory-model', 'Change memory model']] : []),
        ['terminal-updates', 'Terminal updates · ' + (view.terminalUpdates ? 'On' : 'Off')],
        ...(process.env.JOBBER_TIMEZONE ? [] : [['timezone', 'Change time zone']]),
        ['notifications', 'Heartbeat and notification preferences'], ['back', 'Back to review'],
      ]);
      }
      if (action === 'memory-model') await changeMemoryModel(view);
      if (action === 'terminal-updates') {
        const enabled = await ask(confirm({ output, initialValue: view.terminalUpdates,
          message: 'Allow updates in authenticated terminal chats? This affects all active sessions.' }));
        const retained = selectedConnections(saved).some(item => item.id === 'terminal');
        edits.channel = edits.channel.filter(id => id !== 'terminal');
        edits.remove = (edits.remove ?? []).filter(id => id !== 'terminal');
        if (enabled && !retained) edits.channel.unshift('terminal');
        if (!enabled && retained) edits.remove.push('terminal');
      }
      if (action === 'tune') useModel(await ask(tuneSelection(main, metadata)));
      if (action === 'notifications')
        edits.notificationPreferences = await editPreferences(view, edits.notificationPreferences);
      if (action === 'cancel') throw cancel;
      if (action === 'model') await pickModel();
      if (action === 'channel') await pickChannel();
      if (action === 'remove') {
        edits.remove = await removals(saved, edits);
        for (const id of edits.remove) discardPhone(id);
        retainSelectedLines();
      }
      if (action === 'features') edits.feature = await pickFeatures(edits.feature, false);
      if (action === 'repair') {
        const retained = view.connections.filter(item => item.channel !== 'terminal');
        const id = await chooseExplicit('Which connection needs setup?', [...retained.map(item => [item.id, item.id]), ['', 'Back']]);
        if (id.startsWith('telegram') || id.startsWith('linq')) await editPhone(id);
        else if (id && !edits.channel.includes(id) && !edits.repair?.includes(id)) (edits.repair ??= []).push(id);
      }
      if (action === 'withdraw') await updateDestinations(saved, edits, view.connections);
      if (action === 'timezone') await timeZone();
      if (action === 'memory') await memory();
      if (action === 'login') {
        if (view.login.supported) await loginChoice();
        else edits.login = 'no';
      }
      if (action === 'keys') {
        const names = new Set([...Object.keys(view.credentials), ...view.destinations.flatMap(item => item.credentials), 'HINDSIGHT_API_KEY']);
        const options = [...names].filter(name => name !== modelPath && !name.startsWith('JOBBER_TELEGRAM_') && !linqCredential(name) &&
          !Object.values(providers).some(route => route.cloud &&
            (route.fields.includes(name) || route.memoryFields.includes(name) && name !== memoryField(route.key))) &&
          (inputs.source(name) !== 'environment' || Object.values(providerKeys).includes(name)
          || name === 'AGENT_DATA_API_KEY') && !view.manualInputs.includes(name));
        const name = await choose('Which value do you want to replace?', [...options.map(name => [name, name]), ['', 'Back to review']]);
        if (name) await key(name, true);
      }
      if (!['apply', 'defer'].includes(action)) continue;
      if (view.endpoints.length && !await confirmEndpoints(view)) continue;
      // A changed requirement is a new decision. Reuse the displayed approval
      // for any remaining subset. prepareEnvironment checks again after uv/Python.
      const allowed = current => current.downloads.every(item => view.downloads.includes(item)) || approveDownloads(current);
      const result = await prepare({ ...edits, approved: view, restart: view.restart, defer: action === 'defer', 'accept-endpoints': true }, allowed, collectMemoryKey);
      if (view.runtime !== 'stopped' && result.status === 'saved' && visiting.size && action === 'apply')
        return finishRunning(check(), check, inputs, configurePhone, visiting, approvals);
      if (view.runtime !== 'stopped' && !result.live) return result;
      if (['saved', 'needs-memory-login', 'needs-confirmation'].includes(result.status)) return result;
      if (result.live) return finishRunning(result, check, inputs, configurePhone, visiting, approvals);
      if (result.status === 'deferred') return paused('Settings saved.', 'deferred');
      if (view.services.installBeforeSave && result.status === 'memory-model') {
        // No files were published. Keep the approved edits through model
        // selection and show the resulting proposal for a new confirmation.
        afterInstall = result;
        continue;
      }
      if (result.services?.installBeforeSave) {
        if (result.status !== 'memory-install-failed') return paused('Settings unchanged. Installation deferred.', result.status);
        if (!await retryMemory(result)) return paused('Memory setup paused.', 'incomplete');
        await memory();
        continue;
      }
      // An install-only approval never includes launch, even if a package
      // repair makes a previously configured model available.
      if (result.status === 'memory-install-failed' || result.status === 'memory-builtin' || result.status === 'memory-model' ||
          (result.status === 'prepared' && view.nextAction === 'install')) {
        resumeSavedDraft();
        botChecks.clear();
        lineChecks.clear();
        preparedVisits = visiting;
        preparedApprovals = [...approvals].filter(([id]) => visiting.has(id));
        if (result.status === 'memory-builtin') await memory();
        else if (result.status === 'memory-install-failed') {
          if (!await retryMemory(result)) return paused('Memory setup paused.', 'incomplete');
          await memory();
        } else afterInstall = result;
        continue;
      }
      if (result.status === 'memory-paused') return paused('Settings saved. Memory setup paused.');
      if (['needs-install', 'cancelled'].includes(result.status)) {
        const remaining = [
          ...(edits.feature ?? []),
        ];
        const repeat = remaining.length ? ' Select again on return · ' + remaining.join(', ') + '.' : '';
        const interrupted = result.status === 'cancelled' ? 'Setup cancelled. ' : '';
        return { status: result.status, next: interrupted +
          'Settings saved. Preparation unfinished. Review the remaining downloads.' + repeat + '\n' + ownerCommand(home) };
      }
      if (result.status !== 'prepared') return unfinished(result);
      prepared = true;
      for (const item of result.connections) if (item.conversation === 'unavailable') say(item.id + '  ' + item.next);
      if (usesEvePlan(result.models) && !lists.signedIn) {
        const accepted = await approve('Check Eve’s ChatGPT sign-in and sign in if needed? This may renew your session.');
        if (accepted !== true) return paused('Eve’s ChatGPT sign-in check is pending.');
        try { await login(); }
        catch (error) { return paused(error.message); }
        say('✓ Signed in to ChatGPT for Jobber.');
      }
      const extra = result.connections.some(item => item.channel !== 'terminal');
      const first = visitOrder(result.connections).find(item => visiting.has(item.id));
      const next = automatic(first?.app) ? 'Add Jobber to ' + clients[first.app] :
        first?.channel === 'telegram' ? 'Pair Telegram' :
        extra ? 'Check connections' : !result.previousLaunch && canOpenTerminal() ? 'Open chat' : 'Check status';
      const started = await start(confirmEndpoints, result, { next, memoryPermission });
      if (!started) return paused('Startup deferred.', 'prepared');
      if (['needs-memory-login', 'cancelled'].includes(started.status)) return paused(started.next, started.status);
      if (!started.live) return unfinished(started);
      return finishRunning(started, check, inputs, configurePhone, visiting, approvals, !result.previousLaunch);
    }
  } catch (error) {
    if (error !== cancel) throw error;
    if (prepared) return paused('Setup cancelled. Earlier settings are saved.');
    return { status: 'cancelled', next: 'Setup cancelled. Changes not saved. Any sign-in or renewal is separate. Resume privately with\n' + ownerCommand(home) };
  }
}
