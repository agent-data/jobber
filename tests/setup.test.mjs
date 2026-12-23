import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { main, setupArgs } from './model-catalog.mjs';

const hasUv = spawnSync('uv', ['--version'], { env: { PATH: process.env.PATH } }).status === 0;

function installation(extra = {}) {
  const home = mkdtempSync(join(tmpdir(), 'jobber-wizard-'));
  const run = (args, input) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    env: { HOME: home, PATH: process.env.PATH, JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1', ...extra },
    encoding: 'utf8', input,
  });
  const inspect = (...args) => {
    const result = run(['setup', '--json', ...args]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  return { home, run, inspect };
}

test('assisted review reports the next inputs without installing, writing or choosing a model', () => {
  const { home, inspect } = installation();
  assert.deepEqual(inspect().missing, ['provider', 'model', 'channel']);
  const review = inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.deepEqual(review.models.main, main);
  assert.deepEqual(review.models.quick, main);
  assert.deepEqual(review.models.deep, main);
  assert.deepEqual(review.missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
  assert.equal(review.channel, 'terminal');
  assert.equal(review.memory.mode, 'managed');
  assert.equal(review.runtime, 'stopped');
  assert.equal(existsSync(join(home, 'config.json')), false);
  assert.equal(existsSync(join(home, '.env')), false);
});

test('a custom Agent Data connection needs explicit confirmation before using a private key', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ AGENT_DATA_BASE_URL: 'http://127.0.0.1:3000', OPENAI_API_KEY: 'local text' });
  const result = run(['setup', '--credential', 'AGENT_DATA_API_KEY', '--stdin'], 'local text');
  assert.equal(result.status, 0, result.stderr);
  const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--apply'];
  const review = inspect(...flags);
  assert.equal(review.status, 'needs-confirmation');
  assert.match(review.next, /AGENT_DATA_BASE_URL/);
  assert.equal(existsSync(join(home, 'config.json')), false);
  assert.equal(inspect(...flags, '--accept-endpoints').status, 'needs-install');
});

test('iMessage review requires private owner details before enrollment', () => {
  const { inspect, home } = installation();
  const result = inspect(...setupArgs.slice(1), '--channel', 'imessage');
  assert.deepEqual(result.missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
  assert.deepEqual(result.enrollment.missing, ['LINQ_API_KEY', 'JOBBER_LINQ_OWNER_PHONE']);
  assert.ok(result.notices.some(line => line.includes('direct chat participants')));
  assert.equal(existsSync(join(home, 'linq-enrollment.json')), false);
});

test('starting an unfinished setup reports the missing steps without launching anything', () => {
  const { inspect, home } = installation();
  const report = inspect('--start');
  assert.equal(report.status, 'needs-input');
  assert.deepEqual(report.missing, ['provider', 'model', 'channel']);
  assert.equal(report.runtime, 'stopped');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('missing software needs explicit installation consent and supports resuming from saved choices', { skip: !hasUv }, () => {
  const env = { OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' };
  const { inspect, home } = installation(env);
  const saved = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
  assert.equal(saved.status, 'needs-install');
  assert.match(saved.next, /--apply --install/);
  assert.deepEqual(inspect().models.main, main);
  assert.equal(existsSync(join(home, 'hindsight')), false);
  assert.ok(!readFileSync(join(home, '.env'), 'utf8').includes('local input'));
});

test('missing uv gives the owner a setup prerequisite and never starts a download', () => {
  const empty = installation({ PATH: '' });
  const missingUv = empty.inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.match(missingUv.next, /docs.astral.sh\/uv\/getting-started\/installation/);
});

test('apply saves an approved selection, resumes without new choices and leaves review overrides alone',
  { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const { inspect, run, home } = installation({ JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON });
    const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--timezone', 'America/New_York'];
    const pending = inspect(...flags, '--apply');
    assert.equal(pending.status, 'needs-input');
    assert.equal(existsSync(join(home, 'config.json')), false);
    for (const name of pending.missing) {
      const submit = run(['setup', '--credential', name, '--stdin'], 'private text for local setup only');
      assert.equal(submit.status, 0, submit.stderr);
    }
    const prepared = inspect(...flags, '--apply');
    assert.equal(prepared.status, 'prepared');
    assert.equal(prepared.runtime, 'stopped');
    assert.match(prepared.next, /--start/);
    const review = run(['models', 'set', '--role', 'deep', '--provider', main.provider, '--model', main.model, '--reasoning', 'low']);
    assert.equal(review.status, 0, review.stderr);
    const result = inspect('--apply');
    assert.deepEqual(result.models.main, main);
    assert.equal(result.models.deep.reasoning, 'low');
    assert.equal(result.channel, 'terminal');
    assert.equal(result.timezone, 'America/New_York');
    assert.equal(result.memory.model, prepared.memory.model);
    assert.deepEqual(result.services.install, []);
    const config = JSON.parse(run(['config']).stdout);
    assert.equal(config.requested.hindsight.model, result.memory.model);
    assert.equal(config.credentials.AGENT_DATA_API_KEY, true);
  });

test('review distinguishes a missing service from the selected installed environment', () => {
  const flags = [...setupArgs.slice(1), '--channel', 'terminal'];
  const { inspect } = installation();
  const fresh = inspect(...flags);
  assert.deepEqual(fresh.services.install.slice(-2), ['hindsight-api==1.3.1', 'pg0-embedded==0.18.1']);
  const remote = inspect(...flags, '--memory', 'external', '--memory-url', 'http://127.0.0.1:8888');
  assert.equal(remote.memory.mode, 'external');
  assert.equal(remote.services.install.at(-1), 'pg0-embedded==0.18.1');
  assert.equal(remote.services.install.some(pkg => pkg.startsWith('hindsight-api')), false);
});

test('installed managed memory supplies its own model to the review', { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
  const { inspect } = installation({ JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON });
  const result = inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.deepEqual(result.services.install, []);
  assert.equal(result.memory.provider, main.provider);
  assert.ok(result.memory.model);
  assert.equal(result.services.packages['hindsight-api'], '1.3.1');
  assert.equal(result.services.pg0, 'pg0 0.18.1');
});

test('private entry preserves literal keys, existing comments and shell overrides without emitting a value', () => {
  const { home, inspect, run } = installation();
  const file = join(home, '.env');
  const phrase = '  setup # literal $value "quoted" \\n  ';
  const entry = ['setup', '--credential', 'OPENAI_API_KEY', '--stdin'];
  const result = run(entry, phrase + '\r\n');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!(result.stdout + result.stderr).includes('literal'));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(parseEnv(readFileSync(file, 'utf8')).OPENAI_API_KEY, phrase);
  assert.equal(inspect(...setupArgs.slice(1)).credentials.OPENAI_API_KEY, 'file');
  const before = '# existing\r\nOTHER="leave this text"\r\nOPENAI_API_KEY=value # account\r\n';
  writeFileSync(file, before);
  assert.notEqual(run(entry, phrase).status, 0);
  assert.equal(readFileSync(file, 'utf8'), before);
  const replaced = run([...entry, '--replace'], phrase);
  assert.equal(replaced.status, 0, replaced.stderr);
  const after = readFileSync(file, 'utf8');
  assert.ok(after.startsWith('# existing\r\nOTHER="leave this text"\r\n'));
  assert.ok(after.endsWith(' # account\r\n'));
  assert.equal(parseEnv(after).OPENAI_API_KEY, phrase);
  assert.notEqual(run([...entry, '--replace'], '\n').status, 0);
  assert.equal(readFileSync(file, 'utf8'), after);
  const overridden = installation({ OPENAI_API_KEY: phrase });
  assert.equal(overridden.inspect(...setupArgs.slice(1)).credentials.OPENAI_API_KEY, 'environment');
  assert.notEqual(overridden.run([...entry, '--replace'], phrase).status, 0);
  assert.equal(existsSync(join(overridden.home, '.env')), false);
});

test('stopping before setup leaves a new home usable for private setup', () => {
  const home = join(mkdtempSync(join(tmpdir(), 'jobber-stop-')), 'first-run');
  const { run, inspect } = installation({ JOBBER_HOME: home });
  assert.equal(run(['stop']).status, 0);
  assert.deepEqual(inspect().missing, ['provider', 'model', 'channel']);
});

test('an empty optional Linq line cannot trap enrollment in a correction loop', () => {
  const { inspect } = installation({ LINQ_API_KEY: 'local input', JOBBER_LINQ_OWNER_PHONE: '+12025550123', JOBBER_LINQ_LINE: '' });
  const result = inspect(...setupArgs.slice(1), '--channel', 'imessage');
  assert.deepEqual(result.enrollment.missing, []);
  assert.ok(!result.missing.includes('JOBBER_LINQ_LINE'));
});

test('review names managed generation routes without exposing their URLs or preparing an unapproved destination',
  { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const { inspect, home } = installation({
      JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON,
      HINDSIGHT_API_LLM_BASE_URL: 'http://127.0.0.1:9999/v1',
      OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input', HINDSIGHT_API_LLM_API_KEY: 'local input',
    });
    const result = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
    assert.deepEqual(result.endpoints, ['HINDSIGHT_API_LLM_BASE_URL']);
    assert.doesNotMatch(JSON.stringify(result), /9999|local input/);
    assert.equal(result.status, 'needs-confirmation');
    assert.equal(existsSync(join(home, 'config.json')), false);
  });

test('review surfaces operation, member and memory-only SDK bases before installing Hindsight', () => {
  const { inspect } = installation({
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9999',
    HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'http://127.0.0.1:9998',
    HINDSIGHT_API_LLM_1_PROVIDER: 'openai',
    HINDSIGHT_API_LLM_1_BASE_URL: 'http://127.0.0.1:9997',
  });
  const flags = [...setupArgs.slice(1), '--channel', 'terminal'];
  assert.deepEqual(inspect(...flags, '--memory-provider', 'anthropic').endpoints,
    ['ANTHROPIC_BASE_URL', 'HINDSIGHT_API_RETAIN_LLM_BASE_URL', 'HINDSIGHT_API_LLM_1_BASE_URL']);
  assert.deepEqual(inspect(...flags, '--memory', 'external').endpoints, []);
});

test('both new and named connections appear together before choosing a model or granting access', () => {
  const { home, inspect } = installation();
  const review = inspect('--channel', 'terminal', '--channel', 'imessage', '--channel', 'telegram',
    '--channel', 'mcp:claude', '--channel', 'mcp:codex', '--channel', 'a2a');
  assert.deepEqual(review.choices.map(item => item.channel), ['terminal', 'linq', 'telegram', 'mcp', 'a2a']);
  assert.deepEqual(review.connections.map(item => item.id), ['terminal', 'linq', 'telegram', 'mcp:claude', 'mcp:codex', 'a2a']);
  for (const entry of review.connections) assert.ok(entry.conversation && entry.delivery && entry.next);
  assert.match(review.notices.join(' '), /outside.*workspace/);
  assert.match(review.notices.join(' '), /install.*access/i);
  assert.deepEqual(review.destinations, []);
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('assistant setup separates private registration, conversation ownership and delivery', () => {
  const { inspect } = installation();
  const view = inspect('--channel', 'mcp:work', '--channel', 'a2a:home');
  for (const caller of view.connections) {
    assert.equal(caller.delivery, 'not established');
    assert.equal(caller.url, undefined);
    assert.match(caller.next, /npm run status/);
  }
  assert.match(view.connections[0].next, /Streamable HTTP/);
  assert.match(view.connections[1].next, /A2A 1.0/);
  assert.match(view.notices.join(' '), /approvals/);
});

test('setup preserves connection IDs across add, repeat, repair and targeted removal', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const ids = view => view.connections.map(item => item.id);
  const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'mcp:work'];
  assert.equal(inspect(...flags, '--apply').status, 'needs-install');
  assert.deepEqual(ids(inspect()), ['terminal', 'mcp:work']);
  const more = ['--channel', 'mcp:work', '--channel', 'mcp:home', '--apply'];
  inspect(...more);
  inspect(...more);
  assert.deepEqual(ids(inspect('--repair', 'mcp:home', '--apply')), ['terminal', 'mcp:work', 'mcp:home']);
  const before = readFileSync(join(home, 'config.json'), 'utf8');
  assert.deepEqual(ids(inspect('--remove', 'mcp:work')), ['terminal', 'mcp:home']);
  assert.equal(readFileSync(join(home, 'config.json'), 'utf8'), before);
  inspect('--remove', 'mcp:work', '--apply');
  assert.deepEqual(ids(inspect()), ['terminal', 'mcp:home']);
  assert.deepEqual(ids(JSON.parse(run(['config']).stdout).requested), ['terminal', 'mcp:home']);
  assert.deepEqual(ids(JSON.parse(run(['status']).stdout)), ['terminal', 'mcp:home']);
});

test('removing the historical destination preserves its task reference and other private receivers', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  assert.equal(inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply').status, 'needs-install');
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  // Owner-entered settings only. No agent account, credentials or subscription.
  config.setupChannel = 'terminal';
  config.notifications.destination = { kind: 'mcp-events', destinationId: 'private-events-name' };
  config.notifications.destinations = [
    { kind: 'mcp-events', destinationId: 'private-events-name', connectionId: 'mcp:work' },
    { kind: 'hermes', webhookUrl: 'http://127.0.0.1:8080/webhooks/private-route',
      platform: 'telegram', chatId: 'private-address', secretEnv: 'PRIVATE_HERMES_KEY' },
  ];
  writeFileSync(path, JSON.stringify(config));
  const view = inspect('--channel', 'mcp:work');
  assert.doesNotMatch(JSON.stringify(view), /private-(events-name|route|address)/);
  assert.equal(new Set(view.destinations.map(item => item.destination_ref)).size, 3);
  assert.match(view.destinations.find(item => item.kind === 'hermes').next, /PRIVATE_HERMES_KEY/);
  const old = view.destinations.find(item => item.legacy).destination_ref;
  const retained = view.destinations.filter(item => !item.legacy);
  inspect('--channel', 'mcp:work', '--remove-destination', old, '--apply');
  assert.deepEqual(inspect().destinations, retained);
  const current = JSON.parse(run(['config']).stdout).requested.notifications;
  assert.equal(current.destination, null);
  assert.equal(current.legacyRef, old);
  assert.deepEqual(current.destinations, config.notifications.destinations);
});

test('private receiver preparation selects the requested instance and leaves its sibling untouched', () => {
  const { home, run, inspect } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const file = join(home, 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  config.notifications.destinations = ['mcp:work', 'mcp:personal'].map(connectionId =>
    ({ kind: 'mcp-events', destinationId: 'owner-selected', connectionId }));
  writeFileSync(file, JSON.stringify(config));
  const setup = (...args) => spawnSync(process.execPath, ['scripts/setup-events.mjs', ...args],
    { env: { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH }, encoding: 'utf8' });
  assert.notEqual(setup().status, 0);
  for (const { destination_ref, connectionId } of inspect().destinations) {
    const result = setup('--destination', destination_ref);
    assert.equal(result.status, 0, result.stderr);
    const path = join(home, 'mcp-events-' + destination_ref.slice('destination:'.length) + '.json');
    const entry = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(entry.args.slice(-2), ['--connection', connectionId]);
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('a pending phone connection does not block saving or reviewing a second channel', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const setup = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'linq', '--apply');
  assert.equal(setup.status, 'needs-install');
  const next = inspect('--channel', 'mcp:work', '--apply');
  assert.equal(next.status, 'needs-install');
  assert.deepEqual(inspect().connections.map(item => item.id), ['terminal', 'linq', 'mcp:work']);
  assert.match(inspect().connections.find(item => item.id === 'linq').next, /LINQ_API_KEY/);
  assert.equal(existsSync(join(home, 'linq-enrollment.json')), false);
});

test('each additional Linq line gets a private setup step and can reuse the account key', () => {
  const { inspect, run, home } = installation({ LINQ_API_KEY: 'private account input' });
  const args = [...setupArgs.slice(1), '--channel', 'linq', '--channel', 'linq:work'];
  const first = inspect(...args);
  assert.deepEqual(first.phones.map(item => item.id), ['linq', 'linq:work']);
  assert.deepEqual(first.phones.map(item => item.missing), [['JOBBER_LINQ_OWNER_PHONE'], ['JOBBER_LINQ_OWNER_PHONE_work']]);
  assert.ok(!first.notices.join(' ').includes('direct message history'));
  assert.ok(first.notices.some(item => item.includes('reaction')));
  const phone = '+12025550123';
  assert.equal(run(['setup', '--credential', 'JOBBER_LINQ_OWNER_PHONE_work', '--stdin'], phone).status, 0);
  const second = inspect(...args, '--channel', 'telegram:work', '--telegram-poll', 'telegram:work');
  assert.deepEqual(second.phones[1].missing, []);
  assert.equal(second.connections.find(item => item.id === 'telegram:work').mode, 'poll');
  assert.equal(second.credentials.JOBBER_TELEGRAM_WORK_BOT_TOKEN, 'missing');
  assert.equal(second.credentials.JOBBER_LINQ_OWNER_PHONE_work, 'file');
  assert.ok(!JSON.stringify(second).includes(phone));
  assert.ok(!JSON.stringify(second).includes('private account input'));
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('Telegram setup distinguishes dedicated polling from an existing webhook without contacting either bot', () => {
  const { inspect, run, home } = installation();
  const conflict = run(['setup', '--json', '--channel', 'telegram', '--telegram-poll', 'telegram', '--telegram-webhook', 'telegram']);
  assert.equal(conflict.status, 1);
  assert.match(JSON.parse(conflict.stdout).next, /exactly one receiving mode/);
  const view = inspect(...setupArgs.slice(1), '--channel', 'telegram', '--channel', 'telegram:work',
    '--telegram-poll', 'telegram', '--telegram-webhook', 'telegram:work');
  assert.deepEqual(view.connections.map(item => [item.id, item.mode, item.delivery]), [
    ['telegram', 'poll', 'not established'], ['telegram:work', 'webhook', 'not established'],
  ]);
  assert.match(view.connections[0].next, /JOBBER_TELEGRAM_BOT_TOKEN/);
  assert.match(view.connections[1].next, /JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET/);
  assert.ok(view.notices.some(item => item.includes('another poller')));
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('a nested Telegram repair survives a fresh review and repeating it writes nothing', { skip: !hasUv }, async t => {
  const { home, inspect } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const before = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram:work',
    '--telegram-poll', 'telegram:work', '--apply');
  const previous = process.env.JOBBER_HOME;
  process.env.JOBBER_HOME = home;
  t.after(() => { if (previous === undefined) delete process.env.JOBBER_HOME; else process.env.JOBBER_HOME = previous; });
  const { updateSettings } = await import('../models/settings.mjs');
  const repair = () => updateSettings(saved => {
    Object.assign(saved.connections.find(item => item.id === 'telegram:work').telegram, { mode: 'webhook' });
    return saved;
  });
  assert.equal(repair().status, 'saved');
  const after = inspect();
  assert.equal(after.connections.find(item => item.id === 'telegram:work').mode, 'webhook');
  assert.deepEqual(after.connections[0], before.connections[0]);
  assert.deepEqual(after.models, before.models);
  assert.equal(repair().status, 'unchanged');
});

test('saving a Telegram choice leaves other connections usable and pairing out of JSON', { skip: !hasUv }, () => {
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const first = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram:work',
    '--telegram-webhook', 'telegram:work', '--apply');
  assert.ok(first.completed.includes('settings'));
  const entry = inspect('--repair', 'telegram:work', '--apply').connections.find(item => item.id === 'telegram:work');
  assert.equal(entry.mode, 'webhook');
  const text = 'private local input';
  const credential = run(['setup', '--credential', 'JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET', '--stdin'], text);
  assert.equal(credential.status, 0, credential.stderr);
  assert.equal(inspect().credentials.JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET, 'file');
  assert.ok(!JSON.stringify(inspect()).includes(text));
  const pair = run(['setup', '--json', '--pair', 'telegram:work']);
  assert.equal(JSON.parse(pair.stdout).status, 'blocked');
  assert.match(JSON.parse(pair.stdout).next, /private terminal/);
  assert.deepEqual(inspect('--remove', 'telegram:work', '--apply').connections.map(item => item.id), ['terminal']);
});

test('an invalid Telegram credential cannot enroll a bot or block the terminal', { skip: !hasUv }, () => {
  const text = 'incomplete private input';
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input',
    AGENT_DATA_API_KEY: 'local input', JOBBER_TELEGRAM_BOT_TOKEN: text });
  const view = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram',
    '--telegram-poll', 'telegram', '--apply');
  assert.match(view.connections[1].next, /BotFather/);
  assert.ok(!JSON.stringify(view).includes(text));
  const saved = JSON.parse(run(['config']).stdout).requested.connections;
  assert.equal(saved[0].id, 'terminal');
  assert.equal(saved[1].registration, undefined);
});

test('adding Telegram to the host list cannot bypass private pairing', () => {
  const { run, home } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const file = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  settings.notifications.destinations.push({ kind: 'telegram' });
  writeFileSync(file, JSON.stringify(settings));
  const result = run(['setup', '--json']);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).next, /pair.*Telegram/i);
});
