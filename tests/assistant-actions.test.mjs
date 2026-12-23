import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setupArgs } from './model-catalog.mjs';
import { destinationReference, notificationDestination, notificationSettings, sameRecipient } from '../notifications/destination.mjs';

// Owner input for setup only. These are not claims about a listening host.
const actions = ['hermes', 'openclaw'].map(host => ({
  kind: host + '-action', connectionId: 'mcp:' + host, destinationId: 'review',
  webhookUrl: 'http://127.0.0.1:8080/' + (host === 'hermes' ? 'webhooks' : 'hooks') + '/private-review',
  secretEnv: 'JOBBER_' + host.toUpperCase() + '_REVIEW',
}));

test('setup shows the action, possible model work and private repair independently from direct chat delivery', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-action-'));
  const env = { HOME: home, PATH: process.env.PATH, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' };
  const run = (...args) => {
    const result = spawnSync(process.execPath, ['scripts/jobber.mjs', ...args],
      { env, encoding: 'utf8', input: 'local-authored-hook-key' });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private-review|private-address|local-authored-hook-key/);
    return result.stdout;
  };
  run(...setupArgs);
  const file = join(home, 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const direct = { kind: 'hermes', chatId: 'private-address', platform: 'telegram',
    webhookUrl: 'http://127.0.0.1:8080/webhooks/display', secretEnv: 'JOBBER_HERMES_DIRECT' };
  config.notifications.destination = direct;
  config.notifications.destinations = actions;
  writeFileSync(file, JSON.stringify(config));
  const review = (...args) => JSON.parse(run('setup', '--json', ...args)).destinations;
  const initial = review();
  assert.equal(initial.find(entry => entry.legacy).purpose, 'direct');
  for (const action of actions) {
    const entry = initial.find(item => item.connectionId === action.connectionId);
    assert.equal(entry.purpose, 'action');
    assert.match(entry.next, /model/);
    assert.match(entry.next, new RegExp(action.secretEnv));
    assert.equal(entry.delivery, 'missing credentials');
    run('setup', '--credential', action.secretEnv, '--stdin');
    assert.equal(sameRecipient(action, { ...action, secretEnv: 'JOBBER_REPAIRED' }), true);
    assert.equal(sameRecipient(action, { ...action, connectionId: 'mcp:other' }), false);
    assert.equal(sameRecipient(action, { ...action, webhookUrl: action.webhookUrl + '-new' }), false);
    assert.equal(sameRecipient(action, direct), false);
  }
  const after = review();
  assert.deepEqual(JSON.parse(run('status')).destinations, after);
  assert.deepEqual(after.map(item => item.destination_ref), initial.map(item => item.destination_ref));
  assert.ok(after.filter(item => !item.legacy).every(item => item.delivery === 'configured, unverified'));
  const ref = destinationReference(actions[0]);
  assert.deepEqual(review('--remove-destination', ref), after.filter(item => item.destination_ref !== ref));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), config);
});

test('a single Hermes route cannot promise both finished delivery and an assistant action', () => {
  const [action] = actions;
  const destination = { kind: 'hermes', webhookUrl: action.webhookUrl, platform: 'telegram',
    chatId: 'selected', secretEnv: 'JOBBER_HERMES_DISPLAY' };
  assert.throws(() => notificationSettings({ destination, destinations: [action] }), /separate Hermes routes/);
});

test('a fixed Hermes route can identify only one platform, chat and topic', () => {
  const direct = { kind: 'hermes', chatId: 'private-address', platform: 'telegram',
    webhookUrl: 'http://127.0.0.1:8080/p/work/webhooks/display', secretEnv: 'JOBBER_HERMES_DIRECT' };
  for (const edit of [{ chatId: 'selected' }, { threadId: 'topic' }, { platform: 'signal' }]) {
    const different = { ...direct, ...edit, connectionId: 'mcp:hermes', secretEnv: 'JOBBER_OTHER' };
    for (const url of [direct.webhookUrl, direct.webhookUrl.replace('work/webhooks/d', '%77ork/webhooks/%64')]) {
      const alias = { ...different, webhookUrl: url };
      assert.throws(() => notificationSettings({ destination: direct, destinations: [alias] }), /separate Hermes routes/);
      assert.throws(() => notificationSettings({ destinations: [alias, direct] }), /separate Hermes routes/);
    }
    for (const url of [direct.webhookUrl + '-other', direct.webhookUrl.replace('work', 'home')])
      assert.doesNotThrow(() => notificationSettings({ destination: direct, destinations: [{ ...different, webhookUrl: url }] }));
  }
});

test('actions use ordinary private local hooks and preserve the host’s own instructions', () => {
  for (const action of actions) {
    assert.deepEqual(notificationDestination(action), action);
    for (const webhookUrl of [action.webhookUrl.replace('127.0.0.1', 'example.org'),
      action.webhookUrl + '?token=value', action.webhookUrl + '#fragment',
      action.webhookUrl.replace('127.0.0.1', 'key@127.0.0.1')])
      assert.throws(() => notificationDestination({ ...action, webhookUrl }), /loopback/);
    assert.throws(() => notificationDestination({ ...action, model: 'caller choice' }), /host/);
  }
  for (const name of ['agent', 'wake'])
    assert.throws(() => notificationDestination({ ...actions[1], webhookUrl: 'http://127.0.0.1:8080/hooks/' + name }), /mapping/);
});
