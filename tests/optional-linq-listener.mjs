import { once } from 'node:events';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { linqExecutable } from '../scripts/optional-software.mjs';
import { processIdentity } from '../scripts/process-identity.mjs';

const suiteHome = mkdtempSync(join(tmpdir(), 'jobber-listener-private-'));
process.env.JOBBER_HOME = suiteHome;
test.after(() => rmSync(suiteHome, { recursive: true, force: true }));

test('the standalone patch check verifies the prepared CLI', () => {
  const result = spawnSync(process.execPath, ['scripts/check-linq-patch.mjs'],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Verified the Linq CLI/);
});

test('the optional Linq listener requires a private parent channel before managed registration', t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-listener-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = spawnSync(process.execPath,
    [linqExecutable(), 'webhooks', 'listen', '--events', 'message.received'],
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
    [linqExecutable(), 'webhooks', 'listen', '--events', 'message.received'],
    { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: {
      HOME: home, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1', JOBBER_LINQ_STATUS: join(home, 'listener.json'),
    } });
  t.after(() => { if (child.connected) child.disconnect(); });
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
