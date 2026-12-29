import { destinationBindings } from '../notifications/bindings.mjs';
import { configuredDestinations, linqConnections, notificationSettings } from '../notifications/destination.mjs';
import { schedulerEnvironment } from '../scripts/service-environment.mjs';
import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appRoot = fileURLToPath(new URL('../', import.meta.url));

function preparedHome() {
  const home = mkdtempSync(join(tmpdir(), 'jobber-linq-'));
  const result = spawnSync(process.execPath, ['scripts/jobber.mjs', ...setupArgs], {
    cwd: appRoot, env: { ...process.env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return home;
}

// User-created setup inputs only. This does not emulate a provider or qualify messaging.
test('Jobber keeps Linq disabled when no phone owner is enrolled', () => {
  const home = preparedHome();
  try {
    const env = { ...process.env, JOBBER_HOME: home };
    delete env.LINQ_API_KEY;
    delete env.LINQ_WEBHOOK_SECRET;
    const result = spawnSync(process.execPath, ['scripts/jobber.mjs', 'config'], {
      cwd: appRoot, env, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(result.stdout);
    assert.equal(config.requested.linq, null);
    assert.equal(config.credentials.LINQ_API_KEY, false);
    assert.equal(config.credentials.LINQ_WEBHOOK_SECRET, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});


test('Jobber preserves an explicit owner and line as pending configuration', () => {
  const home = preparedHome();
  try {
    const enrollment = { ownerId: 'setup-owner', line: '+15555550101' };
    writeFileSync(join(home, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), linq: enrollment }));
    const result = spawnSync(process.execPath, ['scripts/jobber.mjs', 'config'], {
      cwd: appRoot, env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(result.stdout);
    assert.deepEqual(config.requested.linq, enrollment);
    assert.equal(config.pendingBuild, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('a withdrawn Linq connection keeps legacy settings out of sender discovery', async () => {
  // Same owner-entered legacy settings as the repair case. No provider
  // proof or database row. Withdrawal must short-circuit before a lookup.
  const linq = { ownerId: 'setup-owner', line: '+15555550101' };
  const saved = notificationSettings({ destination: { kind: 'linq', ...linq, chatId: 'first' } });
  const entry = { id: 'linq', channel: 'linq', updates: false };
  const authority = { ...saved, linq, connections: [entry] };
  assert.deepEqual(linqConnections(authority), [{ ...entry, linq }]);
  assert.deepEqual(configuredDestinations(authority), []);
  const env = { LINQ_API_KEY: 'local input' };
  assert.equal(schedulerEnvironment(authority, env).LINQ_API_KEY, undefined);
  const bindings = destinationBindings();
  assert.deepEqual(await bindings.list(authority), []);
  await assert.rejects(bindings.resolve(undefined, authority), /unavailable/);
  await assert.rejects(bindings.validate(saved.destination, authority), /unavailable/);
  delete entry.updates;
  assert.deepEqual(configuredDestinations(authority), [saved.destination]);
  assert.equal(schedulerEnvironment(authority, env).LINQ_API_KEY, env.LINQ_API_KEY);
});

test('repair of a legacy line with multiple configured chats requires private selection in either order', () => {
  const home = preparedHome();
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path));
  config.linq = { ownerId: 'setup-owner', line: '+15555550101' };
  const options = ['first', 'second'].map(chatId => ({ kind: 'linq', ...config.linq, chatId }));
  for (const [destination, other] of [options, options.toReversed()]) {
    config.notifications = { destination, destinations: [other] };
    writeFileSync(path, JSON.stringify(config));
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { inspectLinqSetup, prepareLinqSetup } from './scripts/linq-setup.mjs';
      const review = inspectLinqSetup();
      assert.equal(review.ready, false);
      assert.match(review.next, /choose privately/);
      assert.deepEqual(await prepareLinqSetup(), review);
    `], { encoding: 'utf8', env: { PATH: process.env.PATH, JOBBER_HOME: home, LINQ_API_KEY: 'private local input',
      LINQ_API_V3_CUSTOM_HEADERS: 'disable provider access' } });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(path)), config);
  }
});

test('Jobber rejects an incomplete owner enrollment before build or activation', () => {
  const home = preparedHome();
  try {
    writeFileSync(join(home, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), linq: { line: '+15555550101' } }));
    const result = spawnSync(process.execPath, ['scripts/jobber.mjs', 'config'], {
      cwd: appRoot, env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /linq.ownerId must be a nonempty string/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('Jobber rejects the native missing-sender sentinel as an enrolled owner', () => {
  const home = preparedHome();
  try {
    writeFileSync(join(home, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), linq: { ownerId: 'unknown', line: '+15555550101' } }));
    const result = spawnSync(process.execPath, ['scripts/jobber.mjs', 'config'], {
      cwd: appRoot, env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /linq.ownerId must identify the enrolled sender/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
