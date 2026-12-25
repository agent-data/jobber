import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { inspectSoftware, linqExecutable, openCodeClientFactory, prepareSoftware } from '../scripts/optional-software.mjs';

const checkout = join(import.meta.dirname, '..');

function installation(t) {
  const root = mkdtempSync(join(tmpdir(), 'jobber-software-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Keep the base (including any preview packages) available to Node's ancestor lookup.
  symlinkSync(join(checkout, 'node_modules'), join(root, 'node_modules'));
  symlinkSync(join(checkout, 'patches'), join(root, 'patches'));
  for (const id of ['linq', 'opencode']) {
    const path = join(root, 'optional', id);
    mkdirSync(path, { recursive: true });
    for (const file of ['package.json', 'package-lock.json'])
      copyFileSync(join(checkout, 'optional', id, file), join(path, file));
  }
  process.env.npm_config_offline = 'true';
  return root;
}

test('review leaves the installation alone and ignores software in the base', async t => {
  const root = installation(t);
  const before = readdirSync(join(root, 'optional'), { recursive: true });
  for (const id of ['linq', 'opencode'])
    assert.equal((await inspectSoftware(id, root)).ready, false);
  assert.deepEqual(readdirSync(join(root, 'optional'), { recursive: true }), before);
});

test('prepare OpenCode alone and reuse its local delivery client without another download', async t => {
  const root = installation(t);
  assert.equal((await prepareSoftware('opencode', root)).reused, false);
  assert.equal((await inspectSoftware('opencode', root)).ready, true);
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  const create = await openCodeClientFactory(root);
  assert.equal(typeof create().session.prompt, 'function');
  assert.equal((await prepareSoftware('opencode', root)).reused, true);
});

test('prepare the local Linq command and reject a listener that loses its patch', async t => {
  const root = installation(t);
  assert.equal((await prepareSoftware('linq', root)).ready, true);
  const executable = linqExecutable(root);
  const result = spawnSync(process.execPath, [executable, 'webhooks', 'listen', '--help'], {
    encoding: 'utf8', env: { HOME: root, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' },
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--forward-to/);
  assert.equal((await inspectSoftware('opencode', root)).ready, false);
  assert.ok(executable.startsWith(join(realpathSync(root), 'optional/linq/')));
  // A preview base can still supply @oclif/core after the local dependency disappears.
  const core = join(root, 'optional/linq/current/node_modules/@oclif/core');
  const saved = core + '-saved';
  renameSync(core, saved);
  const ancestor = join(root, 'optional/node_modules/@oclif');
  mkdirSync(ancestor, { recursive: true });
  symlinkSync(saved, join(ancestor, 'core'));
  const version = spawnSync(process.execPath, [executable, '--version'], {
    encoding: 'utf8', env: { HOME: root, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' },
  });
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^@linqapp\/cli\/2\.8\.0 /);
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  assert.throws(() => linqExecutable(root), /Linq.*setup/);
  renameSync(saved, core);
  assert.equal((await inspectSoftware('linq', root)).ready, true);
  const prior = realpathSync(join(root, 'optional/linq/current'));
  const listener = join(executable, '../../dist/commands/webhooks/listen.js');
  rmSync(listener);
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  assert.throws(() => linqExecutable(root), /Linq.*setup/);
  // Withhold the disposable base link, leaving its actual dependencies alone.
  renameSync(join(root, 'node_modules'), join(root, 'saved-base'));
  await assert.rejects(prepareSoftware('linq', root), /listener patch.*exit 1.*base dependencies/);
  assert.equal(realpathSync(join(root, 'optional/linq/current')), prior);
});

test('an offline repair failure preserves a working copy and allows retry', async t => {
  const root = installation(t);
  await prepareSoftware('opencode', root);
  const project = join(root, 'optional/opencode');
  const active = join(project, 'current');
  const prior = realpathSync(active);
  const cache = process.env.npm_config_cache;
  process.env.npm_config_cache = join(root, 'empty');
  const lock = join(active, 'package-lock.json');
  try {
    assert.equal((await prepareSoftware('opencode', root)).reused, true);
    // A lost copy of the installation lock requires verification by reinstall.
    renameSync(lock, join(root, 'saved-lock'));
    await assert.rejects(prepareSoftware('opencode', root), /OpenCode.*npm ci.*setup/);
    assert.equal(realpathSync(active), prior);
    renameSync(join(root, 'saved-lock'), lock);
    assert.equal(typeof (await openCodeClientFactory(root))().session.get, 'function');
  } finally {
    if (cache === undefined) delete process.env.npm_config_cache;
    else process.env.npm_config_cache = cache;
  }
  renameSync(lock, join(root, 'saved-lock'));
  assert.equal((await prepareSoftware('opencode', root)).reused, false);
  assert.equal((await inspectSoftware('opencode', root)).ready, true);
  assert.notEqual(realpathSync(active), prior);
});

// Exercise the actual npm command in a private copy so it cannot prepare tools
// in the contributor's checkout. https://nodejs.org/api/fs.html#fscpsyncsrc-dest-options
function setupInstallation(t) {
  const root = installation(t);
  cpSync(join(checkout, 'scripts'), join(root, 'scripts'), { recursive: true });
  for (const name of ['models', 'agent', 'notifications', 'scheduling', 'package.json'])
    symlinkSync(join(checkout, name), join(root, name));
  const home = mkdtempSync(join(tmpdir(), 'jobber-owner-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  // Preserve only the cache setting across the change of HOME.
  // https://docs.npmjs.com/cli/v11/commands/npm-config/#get
  const cache = spawnSync('npm', ['config', 'get', 'cache'], { encoding: 'utf8' });
  assert.equal(cache.status, 0, cache.stderr);
  const env = { HOME: home, JOBBER_HOME: join(home, 'state'), PATH: process.env.PATH, TMPDIR: tmpdir(),
    npm_config_offline: 'true', npm_config_cache: cache.stdout.trim(), EVE_TELEMETRY_DISABLED: '1' };
  const run = command => spawnSync('npm', command.split(' ').slice(1), { cwd: root, env, encoding: 'utf8' });
  return { root, env, run };
}

for (const [feature, module] of [
  ['linq-contacts', 'commands/contacts/list.js'],
  ['linq-listener', 'lib/webhook-format.js'],
]) test('setup repairs a broken ' + feature + ' import without blocking the other feature', t => {
  const { root, run } = setupInstallation(t);
  const review = 'npm run --silent setup -- --json --software-only --feature ';
  const selected = review + feature;
  assert.equal(JSON.parse(run(selected + ' --install').stdout).status, 'software-ready');
  const current = join(root, 'optional/linq/current');
  const before = realpathSync(current);
  renameSync(join(before, 'node_modules/@linqapp/cli/dist', module), join(root, 'saved.js'));
  const pending = JSON.parse(run(selected).stdout);
  assert.equal(pending.status, 'needs-install');
  assert.deepEqual(pending.downloads, ['Linq CLI']);
  if (feature === 'linq-contacts') {
    assert.equal(JSON.parse(run(review + 'linq-listener').stdout).status, 'software-ready');
    assert.ok(linqExecutable(root).startsWith(before));
  } else {
    assert.equal(JSON.parse(run(review + 'linq-contacts').stdout).status, 'software-ready');
    assert.throws(() => linqExecutable(root), /Linq.*setup/);
  }
  const repaired = JSON.parse(run(pending.next.split('\n').at(-1)).stdout);
  assert.deepEqual(repaired.completed, ['Linq CLI']);
  assert.notEqual(realpathSync(current), before);
  assert.equal(JSON.parse(run(selected).stdout).status, 'software-ready');
});

test('approve only a private check, recover offline and reuse without activating anything', t => {
  const { env, run } = setupInstallation(t);
  const review = 'npm run --silent setup -- --json --software-only --feature opencode-updates';
  const before = JSON.parse(run(review).stdout);
  assert.equal(before.status, 'needs-install');
  assert.deepEqual(before.downloads, ['OpenCode delivery client']);
  const cache = env.npm_config_cache;
  env.npm_config_cache = join(env.HOME, 'empty');
  const failure = run(before.next.split('\n').at(-1));
  assert.equal(failure.status, 1, failure.stdout);
  const blocked = JSON.parse(failure.stdout);
  assert.match(blocked.next, /OpenCode.*npm ci.*exit 1.*offline.*cache/i);
  assert.equal(blocked.next.split('\n').at(-1), review + ' --install');
  assert.equal(failure.stderr.trim(), 'Installing OpenCode delivery client…');
  assert.doesNotMatch(failure.stderr + failure.stdout, /ENOTCACHED|https:|file:|_logs/);
  env.npm_config_cache = cache;
  const retry = run(blocked.next.split('\n').at(-1));
  assert.equal(retry.status, 0, retry.stdout);
  assert.match(retry.stderr, /Installing OpenCode delivery client.*Verifying OpenCode delivery client/s);
  const ready = JSON.parse(retry.stdout);
  assert.equal(ready.status, 'software-ready');
  assert.deepEqual(ready.completed, ['OpenCode delivery client']);
  assert.match(ready.next, /privately/);
  env.npm_config_cache = join(env.HOME, 'empty');
  const reuse = run(review + ' --install');
  assert.equal(reuse.stderr, '');
  const again = JSON.parse(reuse.stdout);
  assert.equal(again.software[0].ready, true);
  assert.deepEqual(again.downloads, []);
  assert.deepEqual(again.completed, []);
  assert.equal(existsSync(env.JOBBER_HOME), false);
});

test('ordinary setup approves both tools once, then reuses them on return', { skip: !process.env.PG0_EXECUTABLE }, t => {
  const { env, run } = setupInstallation(t);
  Object.assign(env, { PG0_EXECUTABLE: process.env.PG0_EXECUTABLE, JOBBER_HINDSIGHT_MODE: 'external',
    OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const setup = 'npm run --silent setup -- --json';
  const flags = ' --feature linq-contacts --feature opencode-updates';
  const result = run(setup + ' --provider openai --model gpt-4.1 --channel terminal' + flags + ' --apply');
  assert.equal(result.status, 0, result.stdout);
  const saved = JSON.parse(result.stdout);
  assert.equal(saved.status, 'needs-install');
  assert.deepEqual(saved.completed, ['settings']);
  assert.deepEqual(saved.downloads, ['Linq CLI', 'OpenCode delivery client']);
  const approved = saved.next.split('\n').at(-1);
  const cache = env.npm_config_cache;
  env.npm_config_cache = join(env.HOME, 'empty');
  const failure = run(approved);
  assert.equal(failure.status, 1, failure.stdout);
  const blocked = JSON.parse(failure.stdout);
  assert.deepEqual(blocked.completed, ['settings']);
  assert.match(blocked.next, /Linq CLI.*npm ci.*exit 1.*offline.*cache/i);
  assert.equal(blocked.next.split('\n').at(-1), approved);
  assert.equal(failure.stderr.trim(), 'Installing Linq CLI…');
  assert.doesNotMatch(failure.stdout + failure.stderr, /local input|ENOTCACHED|_logs/);
  env.npm_config_cache = cache;
  const retry = run(blocked.next.split('\n').at(-1));
  assert.match(retry.stderr, /Installing Linq CLI.*Applying the Linq listener patch.*Verifying Linq CLI/s);
  assert.doesNotMatch(retry.stderr, /local input|https:|file:|_logs/);
  const prepared = JSON.parse(retry.stdout);
  assert.equal(prepared.status, 'prepared');
  assert.deepEqual(prepared.completed, ['settings', 'Linq CLI', 'OpenCode delivery client']);
  assert.deepEqual(prepared.downloads, []);
  assert.deepEqual(prepared.destinations, []);
  assert.equal(prepared.runtime, 'stopped');
  assert.equal(prepared.software.length, 2);
  assert.ok(prepared.software.every(item => item.ready));
  env.npm_config_cache = join(env.HOME, 'empty');
  const again = JSON.parse(run(setup + flags + ' --apply').stdout);
  assert.equal(again.status, 'prepared');
  assert.deepEqual(again.completed, ['settings']);
  assert.deepEqual(JSON.parse(run(setup).stdout).software, []);
});

test('OpenCode delivery ignores a preview client and recognizes a restored installation', async t => {
  const root = installation(t);
  for (const name of ['notifications', 'scripts'])
    cpSync(join(checkout, name), join(root, name), { recursive: true });
  await prepareSoftware('opencode', root);
  const current = join(root, 'optional/opencode/current');
  // Leave a genuine SDK reachable by bare import while the selected copy is unavailable.
  symlinkSync(realpathSync(join(current, 'node_modules')), join(root, 'notifications/node_modules'));
  renameSync(current, join(root, 'saved'));
  const { openOpenCode } = await import(pathToFileURL(join(root, 'notifications/opencode.mjs')));
  const destination = { kind: 'opencode', baseUrl: 'http://127.0.0.1:4096', directory: root,
    sessionId: 'selected-session', passwordEnv: 'JOBBER_TEST_MISSING_OPENCODE_PASSWORD' };
  // Stop at credential lookup even if a regression tries to use the preview SDK.
  assert.equal(process.env[destination.passwordEnv], undefined);
  await assert.rejects(openOpenCode(destination, new AbortController().signal), /OpenCode delivery client.*setup.*--software-only --feature opencode-updates/s);
  renameSync(join(root, 'saved'), current);
  const controller = new AbortController();
  const opening = openOpenCode(destination, controller.signal);
  controller.abort(new Error('Cancelled while loading the client'));
  await assert.rejects(opening, error => error === controller.signal.reason);
  await assert.rejects(openOpenCode(destination, new AbortController().signal), /credential environment variable/);
});

function stoppedInstallation(t) {
  const { env, run } = setupInstallation(t);
  env.JOBBER_HINDSIGHT_MODE = 'external';
  const setup = run('npm run --silent setup -- --provider openai --model gpt-4.1');
  assert.equal(setup.status, 0, setup.stderr);
  const path = join(env.JOBBER_HOME, 'config.json');
  return { env, run, path, settings: JSON.parse(readFileSync(path)) };
}

test('status separates an OpenCode receiver repair from credentials and caller access', t => {
  const { env, run, path, settings } = stoppedInstallation(t);
  settings.connections = [{ id: 'mcp:opencode', channel: 'mcp' }];
  settings.notifications.destination = { kind: 'opencode', baseUrl: 'http://127.0.0.1:1', directory: env.HOME,
    sessionId: 'selected-session', passwordEnv: 'SELECTED_OPENCODE_PASSWORD' };
  writeFileSync(path, JSON.stringify(settings));
  const status = () => JSON.parse(run('npm run --silent status').stdout);
  const { connections, destinations: [receiver] } = status();
  assert.equal(connections[0].software, undefined);
  assert.equal(receiver.delivery, 'missing credentials');
  assert.match(receiver.next, /SELECTED_OPENCODE_PASSWORD/);
  assert.equal(receiver.software.filesVerified, false);
  const review = 'npm run --silent setup -- --json --software-only --feature opencode-updates';
  assert.ok(receiver.software.next.endsWith(review));
  assert.doesNotMatch(JSON.stringify(receiver), /selected-session|127\.0\.0\.1/);
  env.SELECTED_OPENCODE_PASSWORD = 'private local input';
  assert.equal(status().destinations[0].software.filesVerified, false);
  const missing = JSON.parse(run('npm run --silent setup -- --json --start').stdout);
  assert.equal(missing.status, 'needs-input');
  assert.equal(missing.runtime, 'stopped');
  assert.ok(!missing.downloads.includes(receiver.software.label));
  assert.equal(JSON.parse(run(review + ' --install').stdout).status, 'software-ready');
  const [prepared] = status().destinations;
  assert.equal(prepared.software.filesVerified, true);
  assert.equal(prepared.software.next, undefined);
  assert.equal(prepared.delivery, 'configured, unverified');
  assert.equal(prepared.destination_ref, receiver.destination_ref);

  // Observe real module loads without replacing the client or contacting the host.
  // https://nodejs.org/api/module.html#moduleregisterhooksoptions
  env.NODE_OPTIONS = '--import=data:text/javascript,' + encodeURIComponent(`
    import { registerHooks } from 'node:module';
    registerHooks({ load(url, context, next) {
      if (url.includes('/@opencode-ai/sdk/')) console.error('Loading OpenCode SDK');
      return next(url, context);
    } });
  `);
  assert.match(run(review).stderr, /Loading OpenCode SDK/);
  const start = run('npm run --silent setup -- --json --start');
  assert.equal(JSON.parse(start.stdout).status, 'needs-input');
  assert.doesNotMatch(start.stderr, /Loading OpenCode SDK/);
});

test('only a local Linq listener needs the CLI on its next start', t => {
  const { env, run, path, settings } = stoppedInstallation(t);
  // Legacy owner input, without a registered line or a listener receipt.
  settings.linq = { ownerId: 'setup-owner', line: '+15555550101' };
  writeFileSync(path, JSON.stringify(settings));
  const line = () => JSON.parse(run('npm run --silent status').stdout).connections.find(item => item.id === 'linq');
  env.LINQ_WEBHOOK_SECRET = 'private local input';
  assert.equal(line().software, undefined);
  delete env.LINQ_WEBHOOK_SECRET;
  const local = line();
  assert.equal(local.delivery, 'not established');
  assert.equal(local.software.filesVerified, false);
  assert.match(local.software.next, /Linq CLI.*\n.*--software-only --feature linq-listener$/);
  const pending = JSON.parse(run(local.software.next.split('\n').at(-1)).stdout);
  assert.equal(pending.status, 'needs-install');
  assert.equal(JSON.parse(run(pending.next.split('\n').at(-1)).stdout).status, 'software-ready');
  const restored = line();
  assert.equal(restored.software.filesVerified, true);
  assert.equal(restored.software.next, undefined);
  assert.equal(restored.delivery, local.delivery);
  assert.equal(restored.conversation, local.conversation);
  assert.doesNotMatch(JSON.stringify(local), /setup-owner|5555550101|private local input/);
});
