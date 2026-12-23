import { once } from 'node:events';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { processIdentity } from '../scripts/process-identity.mjs';

const suiteHome = mkdtempSync(join(tmpdir(), 'jobber-listener-private-'));
process.env.JOBBER_HOME = suiteHome;
test.after(() => rmSync(suiteHome, { recursive: true, force: true }));

test('the bundled Linq listener requires a private parent channel before managed registration', t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-listener-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = spawnSync(process.execPath,
    ['node_modules/@linqapp/cli/bin/run.js', 'webhooks', 'listen', '--events', 'message.received'],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8', env: {
      HOME: home, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1', JOBBER_LINQ_STATUS: join(home, 'listener.json'),
    } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /private Jobber connection/);
});

test('Jobber can cancel a real CLI launch before Linq registration', async t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-listener-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const child = spawn(process.execPath,
    ['node_modules/@linqapp/cli/bin/run.js', 'webhooks', 'listen', '--events', 'message.received'],
    { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: {
      HOME: home, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1', JOBBER_LINQ_STATUS: join(home, 'listener.json'),
    } });
  const identity = processIdentity(child.pid);
  const result = new Promise(resolve => {
    child.once('exit', () => resolve('exited'));
    child.once('message', value => { child.disconnect(); resolve(value); });
  });
  const closed = once(child, 'exit');
  assert.equal(await result, 'waiting');
  const [code] = await closed;
  assert.notEqual(code, 0);
  const { verifyListenerRemoval } = await import('../scripts/linq-listener.mjs');
  assert.equal(await verifyListenerRemoval({ process: identity, log: join(home, 'listener.json') }), 'not_registered');
});

test('Jobber records the owned process and identifies a failed listener without exposing credentials', async t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-listener-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  delete process.env.LINQ_API_KEY;
  process.env.LINQ_TOKEN = 'unused input from a different application';
  process.env.LINQ_WEBHOOK_SECRET = 'manual secret';
  const { startLinqListener, listenerStatus, verifyListenerRemoval } = await import('../scripts/linq-listener.mjs');
  let owned;
  // No credential. The real CLI stops before making a connection.
  await assert.rejects(startLinqListener(import.meta.dirname + '/..', 'http://127.0.0.1:3000',
    '+15555550101', receipt => { owned = receipt; }), /listener/);
  assert.equal(owned.process.pid, owned.process.group);
  const result = listenerStatus(owned);
  assert.equal(result.ready, false);
  assert.equal(result.running, false);
  assert.equal(JSON.stringify(result).includes(process.env.LINQ_WEBHOOK_SECRET), false);
  assert.equal(JSON.stringify(result).includes(process.env.LINQ_TOKEN), false);
  assert.equal(await verifyListenerRemoval(owned), 'not_registered');
  renameSync(owned.log, owned.log + '.preserved');
  await assert.rejects(verifyListenerRemoval(owned), /uncertain.*registration/i);
});

test('the Codex child cannot inherit private phone or scheduler credentials', async () => {
  const { openCodex } = await import('../notifications/codex.mjs');
  // Inspect a real subprocess environment only. It implements no host protocol.
  const executable = join(suiteHome, 'inspect.mjs');
  const keys = ['LINQ_API_KEY', 'LINQ_WEBHOOK_SECRET', 'JOBBER_CONNECTION_PASSWORD', 'JOBBER_SCHEDULER_DATABASE_URL'];
  for (const key of keys) process.env[key] = 'private local input';
  writeFileSync(executable, `#!${process.execPath}
import { writeFileSync } from 'node:fs';
writeFileSync('inherited.json', JSON.stringify(${JSON.stringify(keys)}.filter(key => Object.hasOwn(process.env, key))));
`, { mode: 0o700 });
  await assert.rejects(openCodex({ kind: 'codex', codexHome: suiteHome, executable }, new AbortController().signal));
  assert.deepEqual(JSON.parse(readFileSync(join(suiteHome, 'inherited.json'))), []);
});

test('private listener history keeps earlier failures after removal verification recovers', async () => {
  delete process.env.LINQ_API_KEY;
  process.env.LINQ_WEBHOOK_SECRET = 'manual secret';
  process.env.LINQ_TOKEN = 'unused input from a different application';
  const { startLinqListener, verifyListenerRemoval } = await import('../scripts/linq-listener.mjs');
  let owned;
  const line = '+15555550101';
  await assert.rejects(startLinqListener(import.meta.dirname + '/..', 'http://127.0.0.1:3000', line,
    receipt => { owned = receipt; }), /listener/);
  const preserved = owned.log + '.saved';
  renameSync(owned.log, preserved);
  await assert.rejects(verifyListenerRemoval(owned), /uncertain/);
  renameSync(preserved, owned.log);
  assert.equal(await verifyListenerRemoval(owned), 'not_registered');
  const history = readFileSync(join(suiteHome, 'logs', 'linq.log'), 'utf8');
  const rows = history.trim().split('\n').map(JSON.parse).filter(row => row.pid === owned.process.pid);
  assert.deepEqual(rows.map(row => row.state), ['waiting', 'connecting', 'startup_failed', 'removal_unverified', 'not_registered']);
  for (const row of rows) {
    assert.ok(Number.isFinite(Date.parse(row.at)));
    assert.deepEqual(Object.keys(row).sort(), ['at', 'listener', 'pid', 'state']);
    assert.ok(owned.log.endsWith(row.listener));
  }
  for (const value of [line, '127.0.0.1', 'manual secret', 'unused input from a different application'])
    assert.ok(!history.includes(value));
});

test('a disconnected Linq account cannot leak its environment to an Eve launch', async () => {
  const { eveEnvironment } = await import('../scripts/settings.mjs');
  const keys = ['LINQ_API_KEY', 'LINQ_WEBHOOK_SECRET', 'LINQ_API_KEY_work', 'LINQ_WEBHOOK_SECRET_work',
    'LINQ_API_V3_API_KEY', 'LINQ_API_V3_CUSTOM_HEADERS', 'JOBBER_LINQ_OWNER_PHONE_work'];
  for (const name of keys) process.env[name] = 'private local input';
  try {
    const environment = eveEnvironment();
    for (const name of keys) assert.ok(!environment[name], name);
  } finally {
    for (const name of keys) delete process.env[name];
  }
});

test('two selected lines have independent startup receipts and native event filters before registration', async () => {
  const { randomBytes } = await import('node:crypto');
  const { startLinqListener, verifyListenerRemoval } = await import('../scripts/linq-listener.mjs');
  delete process.env.LINQ_API_KEY;
  const ids = [randomBytes(16).toString('hex'), randomBytes(16).toString('hex')];
  const listeners = await Promise.all(ids.map(async (registration, index) => {
    let owned;
    const line = ['+12025550101', '+12025550102'][index];
    await assert.rejects(startLinqListener(import.meta.dirname + '/..', 'http://127.0.0.1:3000',
      line, receipt => { owned = receipt; }, { registration }), /listener/);
    assert.equal(await verifyListenerRemoval(owned), 'not_registered');
    return owned;
  }));
  assert.notEqual(listeners[0].process.pid, listeners[1].process.pid);
  assert.notEqual(listeners[0].log, listeners[1].log);
  for (const [index, item] of listeners.entries()) {
    assert.equal(item.target, 'http://127.0.0.1:3000/eve/v1/linq/' + ids[index]);
    assert.deepEqual(item.events, ['message.received', 'reaction.added', 'reaction.removed']);
  }
});

test('credentials for other configured receivers stay separate when Linq is unavailable', async () => {
  const { schedulerEnvironment } = await import('../scripts/service-environment.mjs');
  const { notificationSettings } = await import('../notifications/destination.mjs');
  const notifications = notificationSettings({ destinations: [{
    kind: 'opencode', directory: suiteHome, sessionId: 'selected', baseUrl: 'http://127.0.0.1:3000',
    passwordEnv: 'PRIVATE_RECEIVER_KEY',
  }] });
  process.env.PRIVATE_RECEIVER_KEY = 'local input';
  process.env.LINQ_API_KEY = 'unselected account';
  try {
    const shared = schedulerEnvironment(notifications, {});
    assert.equal(shared.PRIVATE_RECEIVER_KEY, process.env.PRIVATE_RECEIVER_KEY);
    assert.equal(shared.LINQ_API_KEY, undefined);
  } finally {
    delete process.env.PRIVATE_RECEIVER_KEY;
    delete process.env.LINQ_API_KEY;
  }
});
