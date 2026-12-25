import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectLinq, linqExecutable, prepareLinq } from '../scripts/optional-software.mjs';

const checkout = join(import.meta.dirname, '..');

function installation(t) {
  const root = mkdtempSync(join(tmpdir(), 'jobber-software-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Keep the base (including any preview packages) available to Node's ancestor lookup.
  symlinkSync(join(checkout, 'node_modules'), join(root, 'node_modules'));
  symlinkSync(join(checkout, 'patches'), join(root, 'patches'));
  const path = join(root, 'optional/linq');
  mkdirSync(path, { recursive: true });
  for (const file of ['package.json', 'package-lock.json'])
    copyFileSync(join(checkout, 'optional/linq', file), join(path, file));
  process.env.npm_config_offline = 'true';
  return root;
}

test('review leaves the installation alone and ignores software in the base', t => {
  const root = installation(t);
  const before = readdirSync(join(root, 'optional'), { recursive: true });
  assert.equal(inspectLinq({ root }).ready, false);
  assert.deepEqual(readdirSync(join(root, 'optional'), { recursive: true }), before);
});

test('prepare the local Linq command and reject a listener that loses its patch', t => {
  const root = installation(t);
  assert.equal(prepareLinq(root).ready, true);
  const executable = linqExecutable(root);
  const result = spawnSync(process.execPath, [executable, 'webhooks', 'listen', '--help'], {
    encoding: 'utf8', env: { HOME: root, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' },
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--forward-to/);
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
  assert.equal(inspectLinq({ root }).ready, false);
  assert.throws(() => linqExecutable(root), /Linq.*setup/);
  renameSync(saved, core);
  assert.equal(inspectLinq({ root }).ready, true);
  const prior = realpathSync(join(root, 'optional/linq/current'));
  const listener = join(executable, '../../dist/commands/webhooks/listen.js');
  rmSync(listener);
  assert.equal(inspectLinq({ root }).ready, false);
  assert.throws(() => linqExecutable(root), /Linq.*setup/);
  // Withhold the disposable base link, leaving its actual dependencies alone.
  renameSync(join(root, 'node_modules'), join(root, 'saved-base'));
  assert.throws(() => prepareLinq(root), /listener patch.*exit 1.*base dependencies/);
  assert.equal(realpathSync(join(root, 'optional/linq/current')), prior);
});

test('an offline repair failure preserves a working copy and allows retry', t => {
  const root = installation(t);
  prepareLinq(root);
  const project = join(root, 'optional/linq');
  const active = join(project, 'current');
  const prior = realpathSync(active);
  const cache = process.env.npm_config_cache;
  process.env.npm_config_cache = join(root, 'empty');
  const lock = join(active, 'package-lock.json');
  try {
    assert.equal(prepareLinq(root).reused, true);
    // A lost copy of the installation lock requires verification by reinstall.
    renameSync(lock, join(root, 'saved-lock'));
    assert.throws(() => prepareLinq(root), /Linq CLI.*npm ci.*setup/);
    assert.equal(realpathSync(active), prior);
    renameSync(join(root, 'saved-lock'), lock);
    assert.ok(linqExecutable(root).startsWith(prior + '/'));
  } finally {
    if (cache === undefined) delete process.env.npm_config_cache;
    else process.env.npm_config_cache = cache;
  }
  renameSync(lock, join(root, 'saved-lock'));
  assert.equal(prepareLinq(root).reused, false);
  assert.equal(inspectLinq({ root }).ready, true);
  assert.notEqual(realpathSync(active), prior);
});

// Exercise the actual npm command in a private copy so it cannot install the CLI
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
  const review = 'npm run --silent setup -- --json --software-only --feature linq-contacts';
  const before = JSON.parse(run(review).stdout);
  assert.equal(before.status, 'needs-install');
  assert.deepEqual(before.downloads, ['Linq CLI']);
  const cache = env.npm_config_cache;
  env.npm_config_cache = join(env.HOME, 'empty');
  const failure = run(before.next.split('\n').at(-1));
  assert.equal(failure.status, 1, failure.stdout);
  const blocked = JSON.parse(failure.stdout);
  assert.match(blocked.next, /Linq CLI.*npm ci.*exit 1.*offline.*cache/i);
  assert.equal(blocked.next.split('\n').at(-1), review + ' --install');
  assert.equal(failure.stderr.trim(), 'Installing Linq CLI…');
  assert.doesNotMatch(failure.stderr + failure.stdout, /ENOTCACHED|https:|file:|_logs/);
  env.npm_config_cache = cache;
  const retry = run(blocked.next.split('\n').at(-1));
  assert.equal(retry.status, 0, retry.stdout);
  assert.match(retry.stderr, /Installing Linq CLI.*Verifying Linq CLI/s);
  const ready = JSON.parse(retry.stdout);
  assert.equal(ready.status, 'software-ready');
  assert.deepEqual(ready.completed, ['Linq CLI']);
  assert.match(ready.next, /shared-line contacts/);
  env.npm_config_cache = join(env.HOME, 'empty');
  const reuse = run(review + ' --install');
  assert.equal(reuse.stderr, '');
  const again = JSON.parse(reuse.stdout);
  assert.equal(again.software[0].ready, true);
  assert.deepEqual(again.downloads, []);
  assert.deepEqual(again.completed, []);
  assert.equal(existsSync(env.JOBBER_HOME), false);
});

test('ordinary setup prepares Linq once for both features and reuses it on return', { skip: !process.env.PG0_EXECUTABLE }, t => {
  const { env, run } = setupInstallation(t);
  Object.assign(env, { PG0_EXECUTABLE: process.env.PG0_EXECUTABLE, JOBBER_HINDSIGHT_MODE: 'external',
    OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const setup = 'npm run --silent setup -- --json';
  const flags = ' --feature linq-contacts --feature linq-listener';
  const result = run(setup + ' --provider openai --model gpt-4.1 --channel terminal' + flags + ' --apply');
  assert.equal(result.status, 0, result.stdout);
  const saved = JSON.parse(result.stdout);
  assert.equal(saved.status, 'needs-install');
  assert.deepEqual(saved.completed, ['settings']);
  assert.deepEqual(saved.downloads, ['Linq CLI']);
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
  assert.deepEqual(prepared.completed, ['settings', 'Linq CLI']);
  assert.deepEqual(prepared.downloads, []);
  assert.deepEqual(prepared.destinations, []);
  assert.equal(prepared.runtime, 'stopped');
  assert.equal(prepared.software.length, 1);
  assert.deepEqual(prepared.software[0].features.map(item => item.id), ['linq-contacts', 'linq-listener']);
  assert.ok(prepared.software.every(item => item.ready));
  env.npm_config_cache = join(env.HOME, 'empty');
  const again = JSON.parse(run(setup + flags + ' --apply').stdout);
  assert.equal(again.status, 'prepared');
  assert.deepEqual(again.completed, ['settings']);
  assert.deepEqual(JSON.parse(run(setup).stdout).software, []);
});

function stoppedInstallation(t) {
  const { env, run } = setupInstallation(t);
  env.JOBBER_HINDSIGHT_MODE = 'external';
  const setup = run('npm run --silent setup -- --provider openai --model gpt-4.1');
  assert.equal(setup.status, 0, setup.stderr);
  const path = join(env.JOBBER_HOME, 'config.json');
  return { env, run, path, settings: JSON.parse(readFileSync(path)) };
}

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
