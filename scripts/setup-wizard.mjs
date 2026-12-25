import { existsSync } from 'node:fs';
import { readNotificationPreferences } from '../notifications/preferences.mjs';
import { showModelReadiness } from './model-readiness.mjs';
import { confirm, multiselect, password, text } from '@clack/prompts';
import { approveDownloads, ask, cancel, choose, output, pickFeatures, say, showSoftware } from './setup-prompts.mjs';
import { credentialHelp, heartbeatGuidance, privateEntry } from './setup-guidance.mjs';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { login } from './chatgpt-login.mjs';
import { checkMemorySignIn, usesEvePlan } from './setup-memory.mjs';
import { pickSelection } from './model-picker.mjs';
import { assistantNotices, callerAccess, connectionReview, selectedConnections } from './connections.mjs';
import { telegramKeys } from './telegram-account.mjs';
import { providerKeys } from './setup-credentials.mjs';
import { ownerCommand } from './setup-commands.mjs';
import { canOpenTerminal } from './terminal.mjs';
import { openTerminal } from './setup-start.mjs';
import { guideConnections } from './setup-connections.mjs';
import { supportsManagedAddress } from './managed-memory.mjs';
import { servicePlan } from './setup-services.mjs';
import { defaults, home, hindsightAddressIssue, previewSettings, readSettingsFile, settings } from './settings.mjs';

// Review the draft in one place and return here after an edit. Keep private
// guidance out of the transcript. See docs/channels.md and docs/model-controls.md.
async function showReview(review) {
  const { main, quick, deep } = review.models;
  function model(choice) {
    if (!choice) return 'Unavailable';
    const details = [choice.reasoning, choice.speed, choice.modelContextWindowTokens && choice.modelContextWindowTokens + ' tokens'];
    return choice.provider + ' / ' + choice.model + ' (' + details.filter(Boolean).join(', ') + ')';
  }
  say('\nUnsaved review · ' + review.host.home);
  say('Conversation and scheduled work  ' + model(main));
  say('Quick review  ' + (quick === main ? 'Follows main' : model(quick)));
  say('Deep review  ' + (deep === main ? 'Follows main' : model(deep)));
  showModelReadiness(review.modelReadiness);
  say('Memory  ' + review.memory.message + ' ' + review.memory.origin);
  say('Credentials  ' + Object.entries(review.credentials).map(([name, source]) => name + ' (' + source + ')').join(', '));
  const overrides = ['JOBBER_TIMEZONE', 'JOBBER_HINDSIGHT_MODE', 'HINDSIGHT_API_URL', 'HINDSIGHT_API_LLM_PROVIDER']
    .filter(name => process.env[name]);
  if (overrides.length) say('To change these overrides, update the shell or private .env and rerun setup  ' + overrides.join(', '));

  say('\nLocal time zone  ' + review.timezone);
  for (const line of heartbeatGuidance(review.timezone)) say(line);
  // Saving creates only a missing file. Distinguish it from intentionally
  // blank guidance without writing during review. https://nodejs.org/api/fs.html#fsexistssyncpath
  const preferences = await readNotificationPreferences(review.host.workspace);
  say('Notification preferences  ' + preferences.path);
  if (preferences.available) say('Keep your existing guidance. Edit this file to change it.');
  else if (existsSync(preferences.path)) say('This file is blank. Setup keeps it blank. Add guidance before creating a heartbeat.');
  else say('Saving adds a preference for direct mobile messages, adjusted for your instructions, urgency and conversation context.');

  say('\nConnections and updates');
  if (!review.connections.length) say('No conversations selected.');
  for (const item of review.connections)
    say(item.id + '  Conversation · ' + item.conversation + '. Updates · ' + item.delivery + '. ' + item.next);
  for (const item of review.destinations)
    say([item.connectionId, item.kind, item.destination_ref, item.delivery, item.next].filter(Boolean).join('  '));
  if (review.removing.length) say('Remove on save  ' + review.removing.join(', '));
  if (review.repairing.length) say('Repair  ' + review.repairing.join(', '));
  const channels = new Set(review.connections.map(item => item.channel));
  for (const line of review.notices) {
    if (assistantNotices.includes(line) && !channels.has('mcp') && !channels.has('a2a')) continue;
    say(line);
  }
  say('Models receive prompts and tool context. Hindsight receives conversations and job evidence. Search criteria go to agent-data.');
  if (channels.has('linq') || channels.has('telegram')) say('Messaging services handle contacts and messages.');

  say('\nPreparation');
  for (const line of review.services.guidance) say(line);
  showSoftware(review);
  if (review.services.issue) say(review.services.issue);
  say('Saving updates config.json and writes keys for selected services to .env in plaintext. Downloads and startup need separate approval.');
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
async function finishRunning(result, check) {
  const { live, modelReadiness } = result;
  say(result.runtime === 'ready' ? 'Jobber is running.' : 'Jobber could not confirm all services. Some work may still be running.');
  const health = ok => ok ? 'ready' : 'unverified';
  say('Eve ' + health(live.eve) + ' · Hindsight ' + health(live.hindsight) +
    ' · PostgreSQL ' + health(live.postgres) + ' · Scheduler ' + health(live.scheduler));
  const { timing, nextRun } = live;
  const saved = timing ? ' · ' + (timing.type === 'cron' ? timing.cron : timing.at) + ' (' + (timing.timezone ?? 'UTC') + ')' : '';
  const state = live.heartbeat === 'inactive' ? 'inactive (paused)' : live.heartbeat ?? 'unverified';
  say('Heartbeat  ' + state + saved + (nextRun ? ' · next scheduled time ' + nextRun : ''));
  if (live.missingPreferences) say('Heartbeat not created. Restore notification-preferences.md and restart Jobber.');
  if (live.pendingBuild) say('The running build has pending changes. Stop Jobber before rebuilding.');
  showModelReadiness(modelReadiness);
  say('Memory generation, conversation replies and visible updates remain unverified.');
  for (const item of result.connections)
    say(item.id + '  Conversation · ' + item.conversation + '. Updates · ' + item.delivery + '.');
  if (result.status !== 'ready' || modelReadiness?.main.status === 'blocked')
    return { status: 'incomplete', next: 'Inspect status privately before stopping or retrying.\n' + ownerCommand(home, 'status') };
  try { result = await guideConnections(result, check); }
  catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: 'Jobber remains running. Resume connections privately with\n' + ownerCommand(home) };
  }
  if (result.status !== 'ready' || result.modelReadiness?.main.status === 'blocked')
    return { status: 'incomplete', next: 'Jobber readiness changed. Check status before continuing.\n' + ownerCommand(home, 'status') };
  const terminal = result.connections.some(item => item.channel === 'terminal');
  if (result.connections.length) {
    say('When ready, send your first search and ask about one result in the same chat. Models and searches can cost money.');
    say('Check delivery separately. Ask for one scheduled update after restart and verify it appears once, only in the intended chat.');
  }
  if (!terminal) return { status: 'ready', next: 'Check your connections privately with\n' + ownerCommand(home, 'status') };
  const fresh = 'Open a new chat in a fresh terminal without redirecting input or output.\n' + ownerCommand(home, 'connect');
  if (!canOpenTerminal()) return { status: 'ready', next: 'Setup saved. ' + fresh };
  say('Opening Terminal registers a new conversation for updates. Keep the resume command private. Use /exit to leave Jobber running.');
  const accepted = await confirm({ output, initialValue: false, message: 'Open Terminal now?' });
  if (accepted !== true) return { status: 'ready', next: 'Jobber remains running. ' + fresh };
  return { status: 'ready', next: openTerminal()
    ? 'Jobber remains running. Use the displayed resume command to return to that conversation.'
    : 'Setup saved. Chat closed unexpectedly. If you received a session ID, use its resume command.\n' + fresh };
}

export async function wizard({ inputs, runtime, check, review, prepare, start }) {
  const saved = readSettingsFile();
  // Picking a chat without a phone number still requires a line lookup.
  const pickChats = new Set();
  const deferredPhones = new Set();
  const edits = { deferredPhones };
  let main = saved.models?.main;
  let explainedKeys = false;
  let prepared = false;
  async function key(name, replace = false) {
    if (!replace && privateInput(name)?.trim()) return true;
    if (!explainedKeys) {
      say(privateEntry);
      explainedKeys = true;
    }
    const direct = ['openai', 'anthropic'].find(provider => providerKeys[provider] === name);
    if (direct && !publicBase(direct, privateInput(direct.toUpperCase() + '_BASE_URL')))
      say('Use the key for your configured endpoint. Check the destination privately.');
    else if (Object.hasOwn(credentialHelp, name)) say(credentialHelp[name]);
    if (name.startsWith('JOBBER_LINQ_OWNER_PHONE')) say('Enter your own phone number with + and country code.');
    if (name.startsWith('JOBBER_LINQ_LINE')) say('Enter the assigned Linq number with + and country code.');
    if (!await inputs.collect(name, { replace })) throw cancel;
    return true;
  }
  async function confirmEndpoints(view) {
    say('Check these destinations privately before sending data or credentials. ' + view.endpoints.join(', '));
    return ask(confirm({ output, initialValue: false, message: 'Approve these destinations for this step?' }));
  }
  async function pickModel() {
    say('Choose AI access for Jobber. Escape cancels setup.');
    main = await ask(pickSelection(main, { beforeList: provider => key(providerKeys[provider]) }));
    delete edits.speed;
    Object.assign(edits, main);
    if (main.modelContextWindowTokens) edits['context-window'] = String(main.modelContextWindowTokens);
    else delete edits['context-window'];
  }
  async function pickChannel() {
    const connections = selectedConnections(saved);
    const { choices } = connectionReview({ ...saved, connections });
    const savedIds = connections.map(item => item.id);
    const current = selectedConnections(saved, edits).map(item => item.id);
    say(callerAccess);
    // Clack keeps saved selections visible. Removing one requires a deliberate toggle.
    // https://bomb.sh/docs/clack/packages/prompts/#multiselect
    // An empty saved set is a choice too. Seed once, before any draft edits.
    const fresh = !savedIds.length && saved.connections === undefined;
    let selected = fresh && !edits.channel ? ['terminal'] : current;
    for (;;) {
      const options = choices.map(item => ({ value: item.channel, label: item.label, hint: item.prerequisite }));
      for (const value of new Set([...savedIds, ...selected])) {
        if (value.includes(':')) options.push({ value, label: value });
      }
      options.push({ value: 'add', label: 'Add a named account or assistant' });
      const result = await ask(multiselect({ output, options, initialValues: selected, required: fresh,
        message: 'Choose all connections. Space toggles a check. Uncheck a saved one to remove it.' }));
      selected = result.filter(id => id !== 'add');
      if (!result.includes('add')) break;
      const channel = await choose('Name a connection for', choices.filter(item => item.channel !== 'terminal')
        .map(item => [item.channel, item.label]));
      const name = await ask(text({ output, message: 'Short name without private details, such as work',
        validate(value) {
          if (!/^[a-z0-9][a-z0-9_-]*$/.test(value ?? '')) return 'Use lowercase letters, digits, underscores or hyphens.';
          if (selected.includes(channel + ':' + value)) return 'Choose a different name.';
        } }));
      selected.push(channel + ':' + name);
    }
    for (const id of deferredPhones) if (!selected.includes(id)) deferredPhones.delete(id);
    for (const id of pickChats) if (!selected.includes(id)) pickChats.delete(id);
    edits.channel = selected.filter(id => !savedIds.includes(id));
    edits.remove = savedIds.filter(id => !selected.includes(id));
    edits.repair = edits.repair?.filter(id => selected.includes(id));
    keepTelegramModes(selected);
  }
  function keepTelegramModes(selected) {
    // The next review validates mode flags against the new selection.
    for (const flag of ['telegram-poll', 'telegram-webhook'])
      edits[flag] = (edits[flag] ?? []).filter(id => selected.includes(id));
  }
  async function telegramChoices(view) {
    const selected = [...edits.channel, ...edits.repair ?? []];
    const bots = view.connections.filter(item => item.channel === 'telegram' && selected.includes(item.id));
    for (const { id, mode: current } of bots) {
      say('Use a dedicated BotFather bot for local polling. It can interrupt another poller. Jobber never removes a webhook.');
      const mode = await choose('Receive messages on ' + id, [
        ['poll', 'Poll locally with a dedicated bot'], ['webhook', 'Keep my own HTTPS webhook'], ['later', 'Set up later'],
      ], current ?? 'later');
      // Replace this draft only. Deferral drops both flags and keeps any saved receiver.
      keepTelegramModes(selected.filter(other => other !== id));
      if (mode === 'later') continue;
      edits['telegram-' + mode].push(id);
      for (const credential of telegramKeys(id, mode)) await key(credential);
    }
    return bots.length ? review(edits) : view;
  }
  async function timeZone() {
    edits.timezone = await ask(text({ output, message: 'IANA time zone', initialValue: edits.timezone ?? saved.scheduling?.timezone ?? defaults().scheduling.timezone,
      validate(value) {
        try { new Intl.DateTimeFormat('en', { timeZone: value }); }
        catch { return 'Enter an IANA zone such as America/New_York.'; }
      },
    }));
  }
  const externalAddress = process.env.HINDSIGHT_API_URL && !supportsManagedAddress(URL.parse(process.env.HINDSIGHT_API_URL));
  async function memory() {
    const configured = process.env.HINDSIGHT_API_LLM_PROVIDER ?? saved.hindsight?.provider;
    const mode = process.env.JOBBER_HINDSIGHT_MODE;
    const initial = edits.memory ?? mode ?? saved.hindsight?.mode;
    const proposed = edits['memory-provider'] ?? configured ?? main.provider;
    const current = proposed === 'gateway' ? undefined : proposed;
    const label = current === 'chatgpt' ? 'ChatGPT (separate sign-in and plan permission)' : current;
    say('Hindsight stores memories and job evidence. Even with local CPU retrieval, generation can send data to a provider and cost money.');
    // Inspect the host without applying local bind rules to an external URL.
    // The chosen mode still passes ordinary settings validation on review.
    const candidate = { ...saved, hindsight: { ...saved.hindsight, mode: 'external' } };
    const problem = mode !== 'external' && (externalAddress
      ? 'To run Hindsight locally, change or unset HINDSIGHT_API_URL in your shell or private .env.'
      : servicePlan({ ...previewSettings(candidate).values.hindsight, mode: 'managed' }).memoryIssue);
    if (problem) say(problem);
    if (problem && mode === 'managed') {
      say('Change JOBBER_HINDSIGHT_MODE at its source to use an existing service.');
      return;
    }
    const local = mode !== 'external' && !problem;
    const service = await choose('Memory service', [
      ...(local ? [['managed', label ? 'Run Hindsight locally with ' + label + ' for generation' : 'Run Hindsight locally and choose a generation provider']] : []),
      ...(mode === 'managed' ? [] : [['external', 'Use my existing Hindsight service']]),
      ...(local && current && !process.env.HINDSIGHT_API_LLM_PROVIDER ? [['change', 'Run locally with another generation provider']] : []),
    ], local ? initial : 'external');
    edits.memory = service === 'change' ? 'managed' : service;
    if (edits.memory === 'external') {
      delete edits['memory-provider'];
      if (process.env.HINDSIGHT_API_URL) {
        say('Using HINDSIGHT_API_URL. Change this setting at its source to use another service.');
        return;
      }
      const previous = edits['memory-url'] ?? saved.hindsight?.url ?? defaults().hindsight.url;
      // The path may be private. Show only the origin in review.
      // https://bomb.sh/docs/clack/packages/prompts/#password-input
      // https://nodejs.org/api/url.html#urlparseinput-base
      edits['memory-url'] = await ask(password({ output, clearOnError: true,
        message: 'Hindsight API URL without credentials (masked). Enter keeps ' + new URL(previous).origin + ' and its current path.',
        validate: value => hindsightAddressIssue(URL.parse(value || previous)),
      })) || previous;
      return;
    }
    delete edits['memory-url'];
    // Keep the accepted proposal independent of later main model edits.
    // Hindsight resolves its own installed model. See docs/managed-memory.md.
    if (current && service === 'managed') {
      if (!configured) edits['memory-provider'] = current;
      return;
    }
    const choices = [['openai', 'OpenAI API'], ['anthropic', 'Anthropic API'],
      ['chatgpt', 'ChatGPT (separate sign-in and plan permission)']];
    if (current && !choices.some(([name]) => name === current)) choices.push([current, current + ' (configured)']);
    if (!current) {
      say('Gateway requires a separate memory provider. API usage can cost extra.');
      choices.unshift(['back', 'Back to memory services']);
    }
    choices.push(['other', 'Enter another Hindsight provider name']);
    let provider = await choose('Provider for memory generation', choices, current);
    if (provider === 'back') return;
    if (provider === 'other') provider = (await ask(text({ output, message: 'Exact Hindsight provider name',
      validate: value => value?.trim() ? undefined : 'Enter a provider name.' }))).trim();
    if (provider === configured) delete edits['memory-provider'];
    else edits['memory-provider'] = provider;
  }
  try {
    if (runtime !== 'stopped') {
      say('A local record suggests Jobber may already be running. A live check can contact your external Hindsight service with its saved credentials.');
      if (await ask(confirm({ output, initialValue: false, message: 'Check live services and connections without restarting? Choose No for local review.' })))
        return finishRunning(check(), check);
    }
    if (!main) await pickModel();
    if (!saved.scheduling?.timezone && !process.env.JOBBER_TIMEZONE && !defaults().scheduling.timezone) await timeZone();
    await pickChannel();
    if (!process.env.JOBBER_HINDSIGHT_MODE && (!saved.hindsight || (externalAddress && saved.hindsight.mode !== 'external')))
      await memory();
    let chooseTelegram = true;
    for (;;) {
      let view = await review(edits);
      // A blocked service or same-source requirement can be repaired before
      // collecting any private inputs. Keep the draft editable in the meantime.
      const collect = !view.services.issue && !view.manualInputs.length;
      const needsMemoryAccess = view.services.managed && view.missing.some(name =>
        name === view.memory.credential || name.startsWith('HINDSIGHT_API_'));
      if ((!edits.memory && needsMemoryAccess && !process.env.JOBBER_HINDSIGHT_MODE) ||
          (collect && view.missing.includes('memory-provider') && process.env.HINDSIGHT_API_LLM_PROVIDER !== 'gateway')) {
        await memory();
        continue;
      }
      if (collect && chooseTelegram) {
        view = await telegramChoices(view);
        chooseTelegram = false;
      }
      const phone = collect && view.phones.find(item => item.preparing && item.missing.length && !pickChats.has(item.id));
      if (phone) {
        const complete = await ask(confirm({ output, message: 'Enter private details for ' + phone.id + '? You can pick a chat with just the account key or repair later.' }));
        if (complete) {
          for (const name of phone.missing) {
            if (name.startsWith('JOBBER_LINQ_OWNER_PHONE') && !process.env[name] &&
                !await ask(confirm({ output, message: 'Match your phone number? Choose No to pick an existing direct chat privately.' }))) {
              pickChats.add(phone.id);
              continue;
            }
            await key(name, Boolean(process.env[name]?.trim()));
          }
          continue;
        }
        deferredPhones.add(phone.id);
        continue;
      }
      if (collect && view.missing.length) {
        for (const missing of view.missing) {
          if (Object.hasOwn(view.credentials, missing)) await key(missing, Boolean(privateInput(missing)?.trim()));
        }
        view = await review(edits);
      }
      const canSave = !view.services.issue && !view.missing.length;
      await showReview(view);
      if (view.missing.length && view.next !== view.services.issue) say(view.next);
      const action = await choose('Review your choices', [
        ...(canSave ? [['apply', view.downloads.length ? 'Save choices and review downloads' : 'Save and prepare Jobber']] : []),
        ['model', 'Change provider or model'], ['keys', 'Change a private credential'], ['channel', 'Change connections'],
        ['features', 'Choose additional software for Linq'],
        ...(view.connections.some(item => !edits.channel.includes(item.id)) ? [['repair', 'Repair a saved connection']] : []),
        ...(view.destinations.length || edits['remove-destination']?.length ? [['withdraw', 'Withdraw an update destination']] : []),
        ['memory', 'Change memory service'],
        ...(process.env.JOBBER_TIMEZONE ? [] : [['timezone', 'Change time zone']]),
        ['cancel', 'Cancel setup'],
      ]);
      if (action === 'cancel') throw cancel;
      if (action === 'model') await pickModel();
      if (action === 'channel') await pickChannel();
      if (action === 'features') edits.feature = await pickFeatures(edits.feature, false);
      if (action === 'repair') {
        const retained = view.connections.filter(item => !edits.channel.includes(item.id));
        edits.repair = await ask(multiselect({ output, message: 'Which connections need setup again?',
          options: retained.map(item => ({ value: item.id, label: item.id })), initialValues: edits.repair, required: false }));
        for (const { id } of retained) {
          deferredPhones.delete(id);
          pickChats.delete(id);
        }
        // Ask again for selected repairs and discard changes to abandoned ones.
        keepTelegramModes(edits.channel);
      }
      if (action === 'repair' || action === 'channel') chooseTelegram = true;
      if (action === 'withdraw') {
        const { destinations } = await review({ ...edits, 'remove-destination': [] });
        edits['remove-destination'] = await ask(multiselect({ output, message: 'Which receivers should stop getting updates?',
          options: destinations.map(item => ({ value: item.destination_ref, label: [item.connectionId, item.kind, item.destination_ref].filter(Boolean).join(' ') })),
          initialValues: edits['remove-destination'], required: false }));
      }
      if (action === 'timezone') await timeZone();
      if (action === 'memory') await memory();
      if (action === 'keys') {
        const names = new Set([...Object.keys(view.credentials), ...view.destinations.flatMap(item => item.credentials), 'HINDSIGHT_API_KEY']);
        const options = [...names].filter(name => inputs.source(name) !== 'environment' && !view.manualInputs.includes(name));
        const name = await choose('Which value do you want to replace?', [...options.map(name => [name, name]), ['', 'Back to review']]);
        if (name) await key(name, true);
      }
      if (action !== 'apply') continue;
      if (view.endpoints.length && !await confirmEndpoints(view)) continue;
      const result = await prepare({ ...edits, 'accept-endpoints': true }, approveDownloads);
      if (['needs-install', 'cancelled'].includes(result.status)) {
        const remaining = [
          ...view.phones.filter(phone => phone.preparing).map(phone => 'Repair ' + phone.id),
          ...(edits.feature ?? []),
        ];
        const repeat = remaining.length ? ' Select again on return · ' + remaining.join(', ') + '.' : '';
        const interrupted = result.status === 'cancelled' ? 'Setup cancelled. ' : '';
        return { status: result.status, next: interrupted +
          'Settings saved. Preparation unfinished. Review the remaining downloads.' + repeat + '\n' + ownerCommand(home) };
      }
      if (result.status !== 'prepared') return unfinished(result);
      prepared = true;
      say('Prepared · settings saved and required software ready. Connections and model access still need checking.');
      say(result.memory.message);
      for (const item of result.connections) say(item.id + '  ' + item.next);
      if (usesEvePlan(result.models)) {
        const accepted = await confirm({ output, initialValue: false,
          message: 'Check Eve’s ChatGPT sign-in and sign in if needed? This may renew your session.' });
        if (accepted !== true) return paused('Eve’s ChatGPT sign-in check is pending.');
        try { await login(); }
        catch (error) { return paused(error.message); }
        say('Eve sign-in checked. Model access and inference remain unverified.');
      }
      if (result.memory.chatgpt) {
        const pending = await checkMemorySignIn(result, settings().values.hindsight, { interactive: true });
        if (pending) return paused(pending.next, pending.status);
      }
      say('Starting may register listeners and resume interrupted work, scheduled checks and deliveries. Providers may apply charges.');
      const started = await start(current => {
        const destinations = current.endpoints.length ? ' Approve sending data and credentials to ' + current.endpoints.join(', ') + '?' : '';
        return ask(confirm({ output, initialValue: false,
          message: 'Build and start Jobber now?' + destinations }));
      });
      if (!started) return paused('Startup deferred.', 'prepared');
      return started.live ? finishRunning(started, check) : unfinished(started);
    }
  } catch (error) {
    if (error !== cancel) throw error;
    if (prepared) return paused('Setup cancelled.');
    return { status: 'cancelled', next: 'Setup cancelled. Changes not saved. Any sign-in or renewal is separate. Resume privately with\n' + ownerCommand(home) };
  }
}
