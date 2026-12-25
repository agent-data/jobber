import { showModelReadiness } from './model-readiness.mjs';
import { confirm, isCancel, multiselect, select, text } from '@clack/prompts';
import { privateInput } from '../models/direct-endpoints.mjs';
import { login } from './chatgpt-login.mjs';
import { checkMemorySignIn, signInSteps, usesEvePlan } from './setup-memory.mjs';
import { pickSelection } from './model-picker.mjs';
import { accessNotices, connectionReview, selectedConnections } from './connections.mjs';
import { providerKeys } from './setup-credentials.mjs';
import { defaults, readSettingsFile, settings } from './settings.mjs';

const output = process.stderr;
const say = line => output.write(line + '\n');
const cancel = Symbol('cancel');
async function ask(promise) {
  const value = await promise;
  if (isCancel(value) || value === null) throw cancel;
  return value;
}
function choose(message, choices, initialValue) {
  return ask(select({ output, message, initialValue, options: choices.map(([value, label]) => ({ value, label })) }));
}
function showReview(review) {
  const model = choice => choice ? `${choice.provider} / ${choice.model} (${choice.reasoning})` : 'Unavailable';
  say(`\nConversation and scheduled work  ${model(review.models.main)}`);
  say('Quick review  ' + model(review.models.quick));
  say('Deep review  ' + model(review.models.deep));
  showModelReadiness(review.modelReadiness);
  say('Memory  ' + review.memory.message + ' ' + review.memory.origin);
  for (const item of review.connections)
    say(`${item.id}  Conversation ${item.conversation}. Updates ${item.delivery}. ${item.next}`);
  for (const item of review.destinations)
    say(`${item.connectionId ?? ''} ${item.kind}  ${item.destination_ref}  ${item.delivery}. ${item.next}`);
  if (review.removing.length) say('Remove  ' + review.removing.join(', '));
  if (review.repairing.length) say('Repair  ' + review.repairing.join(', '));
  say('Local time zone  ' + review.timezone);
  say('Credentials  ' + Object.entries(review.credentials).map(([name, source]) => name + ' (' + source + ')').join(', '));
  for (const line of review.notices) say(line);
  for (const line of review.services.guidance) say(line);
  if (review.services.install.length) say('Software to install  ' + review.services.install.join(', '));
  if (review.services.issue) say(review.services.issue);
}

export async function wizard({ inputs, review, prepare, start }) {
  const saved = readSettingsFile();
  const edits = {};
  let main = saved.models?.main;
  async function key(name, replace = false) {
    if (!replace && privateInput(name)?.trim()) return true;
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
    say('Choose a provider. Use an exact ID before entering a key, or use a provider key to refresh the list. For ChatGPT, choose sign-in, refresh or an exact ID. No test prompt is sent.');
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
    for (const line of accessNotices) say(line);
    // Clack keeps saved selections visible. Removing one requires a deliberate toggle.
    // https://bomb.sh/docs/clack/packages/prompts/#multiselect
    let selected = current;
    for (;;) {
      const options = choices.map(item => ({ value: item.channel, label: item.label, hint: item.prerequisite }));
      for (const value of new Set([...savedIds, ...selected])) {
        if (value.includes(':')) options.push({ value, label: value });
      }
      options.push({ value: 'add', label: 'Add a named account or assistant' });
      const result = await ask(multiselect({ output, options, initialValues: selected, required: !savedIds.length,
        message: 'Choose all connections. Uncheck a saved one to remove it.' }));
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
  async function telegramChoices() {
    const selected = [...edits.channel, ...edits.repair ?? []];
    for (const id of selected.filter(id => id.split(':')[0] === 'telegram')) {
      if (edits['telegram-poll'].includes(id) || edits['telegram-webhook'].includes(id)) continue;
      say('Use a dedicated BotFather bot for local polling. It can interrupt another poller. Jobber never removes a webhook.');
      const mode = await choose('Receive messages on ' + id, [
        ['poll', 'Poll locally with a dedicated bot'], ['webhook', 'Keep my own HTTPS webhook'], ['later', 'Set up later'],
      ], connectionsMode(id) ?? 'later');
      if (mode === 'later') continue;
      edits['telegram-' + mode].push(id);
      const item = (await review(edits)).connections.find(entry => entry.id === id);
      for (const credential of item.credentials) await key(credential);
    }
  }
  function connectionsMode(id) {
    return saved.connections?.find(item => item.id === id)?.telegram?.mode;
  }
  async function timeZone() {
    edits.timezone = await ask(text({ output, message: 'IANA time zone', initialValue: edits.timezone ?? saved.scheduling?.timezone ?? defaults().scheduling.timezone,
      validate(value) {
        try { new Intl.DateTimeFormat('en', { timeZone: value }); }
        catch { return 'Enter an IANA zone such as America/New_York.'; }
      },
    }));
  }
  async function memory() {
    const configured = process.env.HINDSIGHT_API_LLM_PROVIDER ?? saved.hindsight?.provider;
    const mode = process.env.JOBBER_HINDSIGHT_MODE ?? saved.hindsight?.mode;
    edits.memory = await choose('Memory service', [['managed', 'Run Hindsight locally'], ['external', 'Use my Hindsight API']],
      edits.memory ?? mode);
    if (edits.memory === 'external') {
      delete edits['memory-provider'];
      edits['memory-url'] = await ask(text({ output, message: 'Hindsight API URL without credentials',
        initialValue: edits['memory-url'] ?? process.env.HINDSIGHT_API_URL ?? saved.hindsight?.url ?? defaults().hindsight.url }));
      return;
    }
    delete edits['memory-url'];
    const current = edits['memory-provider'] ?? configured ?? (main.provider === 'gateway' ? undefined : main.provider);
    const choices = [['openai', 'OpenAI API'], ['anthropic', 'Anthropic API'],
      ['chatgpt', 'ChatGPT (separate sign-in and plan permission)']];
    if (current && !choices.some(([name]) => name === current)) choices.push([current, current + ' (configured)']);
    if (!current) {
      say('Gateway requires a separate memory provider. API usage can cost extra.');
      choices.unshift(['cancel', 'Cancel without choosing a provider']);
    }
    choices.push(['other', 'Enter another Hindsight provider name']);
    let provider = await choose('Provider for memory generation', choices, current);
    if (provider === 'cancel') throw cancel;
    if (provider === 'other') provider = (await ask(text({ output, message: 'Exact Hindsight provider name',
      validate: value => value?.trim() ? undefined : 'Enter a provider name.' }))).trim();
    if (provider === configured) delete edits['memory-provider'];
    else edits['memory-provider'] = provider;
  }
  try {
    const initial = await review(edits);
    for (const line of initial.guidance) say(line);
    for (const choice of initial.choices) say(choice.label + '  ' + choice.prerequisite);
    showModelReadiness(initial.modelReadiness);
    if (initial.connections.length) say('Already selected  ' + initial.connections.map(item => item.id).join(', '));
    say('Choose multiple connections or name additional accounts. Escape cancels setup.');
    if (!initial.timezone) await timeZone();
    if (!main) await pickModel();
    await pickChannel();
    if (!saved.hindsight && !process.env.JOBBER_HINDSIGHT_MODE && !process.env.HINDSIGHT_API_LLM_PROVIDER)
      await memory();
    let chooseTelegram = true;
    for (;;) {
      let view = await review(edits);
      if (view.missing.includes('memory-provider')) { await memory(); continue; }
      if (view.manualInputs.length) return view;
      if (chooseTelegram) {
        await telegramChoices();
        chooseTelegram = false;
        if (edits['telegram-poll'].length || edits['telegram-webhook'].length) view = await review(edits);
      }
      const phone = view.phones.find(item => item.preparing && item.missing.length && !edits.skipPhones?.has(item.id));
      if (phone) {
        const complete = await ask(confirm({ output, message: 'Enter private details for ' + phone.id + '? You can pick a chat with just the account key or repair later.' }));
        if (complete) {
          for (const name of phone.missing) {
            if (name.startsWith('JOBBER_LINQ_OWNER_PHONE') && !process.env[name] &&
                !await ask(confirm({ output, message: 'Match your phone number? Choose No to pick an existing direct chat privately.' }))) {
              (edits.skipPhones ??= new Set()).add(phone.id);
              continue;
            }
            await key(name, Boolean(process.env[name]?.trim()));
          }
          continue;
        }
        (edits.skipPhones ??= new Set()).add(phone.id);
        continue;
      }
      for (const missing of view.missing) {
        if (!Object.hasOwn(view.credentials, missing)) return view;
        await key(missing, Boolean(privateInput(missing)?.trim()));
      }
      if (view.missing.length) view = await review(edits);
      showReview(view);
      const action = await choose('Review your choices', [
        ...(view.services.issue ? [] : [['apply', view.services.install.length ? 'Save choices and review downloads' : 'Save and prepare Jobber']]),
        ['model', 'Change provider or model'], ['keys', 'Change a private credential'], ['channel', 'Change connections'],
        ...(view.connections.some(item => !edits.channel.includes(item.id)) ? [['repair', 'Repair a saved connection']] : []),
        ...(view.destinations.length || edits['remove-destination']?.length ? [['withdraw', 'Withdraw an update destination']] : []),
        ['memory', 'Change memory service'], ['timezone', 'Change time zone'], ['cancel', 'Cancel setup'],
      ], view.services.issue ? 'cancel' : 'apply');
      if (action === 'cancel') throw cancel;
      if (action === 'model') await pickModel();
      if (action === 'channel') await pickChannel();
      if (action === 'repair') {
        edits.skipPhones?.clear();
        const retained = view.connections.filter(item => !edits.channel.includes(item.id));
        edits.repair = await ask(multiselect({ output, message: 'Which connections need setup again?',
          options: retained.map(item => ({ value: item.id, label: item.id })), initialValues: edits.repair, required: false }));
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
        const name = await choose('Which value do you want to replace?', [...names].map(name => [name, name]));
        await key(name, true);
      }
      if (action !== 'apply') continue;
      if (view.endpoints.length && !await confirmEndpoints(view)) continue;
      const result = await prepare({ ...edits, 'accept-endpoints': true }, saved => {
        say('Settings saved. Software to install  ' + saved.services.install.join(', '));
        for (const line of saved.services.guidance) say(line);
        return ask(confirm({ output, message: 'Install the listed software now?', initialValue: false }));
      });
      if (result.status !== 'prepared') return result;
      say(result.memory.message);
      for (const item of result.connections) say(item.id + '  ' + item.next);
      if (usesEvePlan(result.models)) {
        const next = result.memory.chatgpt ? signInSteps(result.models) : 'Sign in with npm run models -- login. ' + result.next;
        const accepted = await confirm({ output, initialValue: false,
          message: 'Check Eve’s ChatGPT sign-in and sign in if needed? This may renew your session.' });
        if (accepted !== true) return { status: 'cancelled', next };
        try { await login(); }
        catch (error) { return { status: 'cancelled', next: error.message + '\n' + next }; }
        say('Eve sign-in checked. Model access and inference remain unverified.');
      }
      if (result.memory.chatgpt) {
        const pending = await checkMemorySignIn(result, settings().values.hindsight, { interactive: true });
        if (pending) return pending;
      }
      return await start(current => {
        const destinations = current.endpoints.length ? ' Approve sending data and credentials to ' + current.endpoints.join(', ') + '?' : '';
        return ask(confirm({ output, initialValue: false,
          message: 'Build and start Jobber now? Scheduled work and deliveries can resume and incur charges.' + destinations }));
      }) ?? result;
    }
  } catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: 'Setup cancelled. Completed steps are preserved. Resume in this terminal with\nnpm run setup' };
  }
}
