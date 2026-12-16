import { confirm, isCancel, select, text } from '@clack/prompts';
import { pickSelection } from './model-picker.mjs';
import { providerKeys } from './setup-credentials.mjs';
import { defaults, home, readSettingsFile } from './settings.mjs';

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
  if (review.quickIssue) say(review.quickIssue);
  say('Deep review  ' + model(review.models.deep));
  say('Memory  ' + review.memory.message + ' ' + review.memory.origin);
  say(`Conversation and updates  ${review.channel === 'terminal' ? 'Terminal' : 'iMessage via Linq'}`);
  say('Local time zone  ' + review.timezone);
  say('Credentials  ' + Object.entries(review.credentials).map(([name, source]) => name + ' (' + source + ')').join(', '));
  for (const line of review.notices) say(line);
  say(review.services.install.length ? 'Downloads  ' + review.services.install.join(', ') : 'Reusing installed software.');
  if (review.services.issue) say(review.services.issue);
}

export async function wizard({ inputs, review, prepare, start }) {
  const saved = readSettingsFile();
  const edits = {};
  let main = saved.models?.main;
  async function key(name, replace = false) {
    if (!replace && process.env[name]?.trim()) return true;
    if (name === 'AGENT_DATA_API_KEY') say('Get your job search key at https://agent-data.motie.dev/.');
    if (name === 'JOBBER_LINQ_OWNER_PHONE') say('Enter your own iMessage number with + and country code.');
    if (name === 'JOBBER_LINQ_LINE') say('Enter the assigned Linq number with + and country code.');
    if (!await inputs.collect(name, { replace })) throw cancel;
    return true;
  }
  async function pickModel() {
    say('Choose an API provider. Jobber requests its model list after you enter a key. No test prompt is sent.');
    main = await ask(pickSelection(main, { beforeList: provider => key(providerKeys[provider]) }));
    Object.assign(edits, main);
    if (main.modelContextWindowTokens) edits['context-window'] = String(main.modelContextWindowTokens);
    else delete edits['context-window'];
  }
  async function pickChannel() {
    edits.channel = await choose('Where will you talk to Jobber and receive updates?',
      [['terminal', 'Terminal'], ['imessage', 'iMessage via an existing Linq account']], edits.channel ?? saved.setupChannel);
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
    edits.memory = await choose('Memory service', [['managed', 'Run Hindsight locally on CPU'], ['external', 'Use my Hindsight API']],
      edits.memory ?? saved.hindsight?.mode);
    if (edits.memory === 'external') {
      edits['memory-url'] = await ask(text({ output, message: 'Hindsight API URL without credentials',
        initialValue: edits['memory-url'] ?? saved.hindsight?.url ?? defaults().hindsight.url }));
    } else {
      edits['memory-url'] = defaults().hindsight.url;
      edits['memory-provider'] = await choose('Provider for memory generation',
        [['openai', 'OpenAI'], ['anthropic', 'Anthropic']], edits['memory-provider'] ?? saved.hindsight?.provider);
    }
  }
  try {
    say(`Jobber keeps local settings in ${home}. Keys are masked here and saved as plaintext in a private .env file. Escape cancels.`);
    if (!main) await pickModel();
    await key('AGENT_DATA_API_KEY');
    if (!saved.setupChannel && !saved.linq) await pickChannel();
    if (!process.env.JOBBER_TIMEZONE && !saved.scheduling?.timezone && !defaults().scheduling.timezone) await timeZone();
    for (;;) {
      let view = await review(edits);
      if (view.missing.includes('memory-provider')) { await memory(); continue; }
      if (view.enrollment?.missing.length) say(view.enrollment.next);
      for (const missing of view.missing) {
        if (!Object.hasOwn(view.credentials, missing)) return view;
        await key(missing, Boolean(process.env[missing]?.trim()));
      }
      if (view.missing.length) view = await review(edits);
      if (view.enrollment?.missing.length) continue;
      showReview(view);
      const action = await choose('Review your choices', [
        ...(view.services.issue ? [] : [['apply', view.services.install.length ? 'Save and prepare the listed downloads' : 'Save and prepare Jobber']]),
        ['model', 'Change provider or model'], ['keys', 'Change a private credential'], ['channel', 'Change conversation'],
        ['memory', 'Change memory service'], ['timezone', 'Change time zone'], ['cancel', 'Cancel setup'],
      ], view.services.issue ? 'cancel' : 'apply');
      if (action === 'cancel') throw cancel;
      if (action === 'model') await pickModel();
      if (action === 'channel') await pickChannel();
      if (action === 'timezone') await timeZone();
      if (action === 'memory') await memory();
      if (action === 'keys') {
        const names = new Set([...Object.keys(view.credentials), 'HINDSIGHT_API_KEY']);
        if (view.channel === 'imessage') names.add('JOBBER_LINQ_LINE');
        const name = await choose('Which value do you want to replace?', [...names].map(name => [name, name]));
        await key(name, true);
      }
      if (action !== 'apply') continue;
      if (view.endpoints.length && !await ask(confirm({ output, initialValue: false,
        message: 'Allow these credentials to reach the custom destinations you checked?' }))) continue;
      const result = await prepare({ ...edits, install: view.services.install.length > 0, 'accept-endpoints': true });
      if (result.status !== 'prepared') return result;
      say(result.memory.message);
      if (!await ask(confirm({ output, message: 'Build and start Jobber now? Scheduled work can incur charges.', initialValue: false })))
        return result;
      return await start();
    }
  } catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: 'Setup cancelled. Completed steps are preserved. Run npm run setup to resume.' };
  }
}
