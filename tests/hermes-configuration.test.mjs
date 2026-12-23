import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination, sameRecipient } from '../notifications/destination.mjs';

// Legitimate user-authored configuration inputs. These are not Hermes host records.
const selected = {
  kind: 'hermes', webhookUrl: 'http://127.0.0.1:8644/webhooks/jobber',
  platform: 'telegram', chatId: 'user-selected-chat', secretEnv: 'JOBBER_HERMES_SECRET',
};

test('Hermes configuration retains the selected native route and conversation, without a secret value', () => {
  assert.deepEqual(notificationDestination(selected), selected);
  assert.equal(sameRecipient(selected, { ...selected, secretEnv: 'ROTATED_HERMES_SECRET' }), true);
  for (const change of [
    { webhookUrl: 'http://127.0.0.1:8644/p/other/webhooks/jobber' },
    { platform: 'discord' }, { chatId: 'different-chat' }, { threadId: 'selected-topic' },
  ]) assert.equal(sameRecipient(selected, { ...selected, ...change }), false);
  const topic = { ...selected, threadId: 'selected-topic' };
  assert.deepEqual(notificationDestination(topic), topic);
  assert.equal(sameRecipient(topic, { ...topic }), true);
});

test('an unconfigured Hermes key leaves other choices usable and supports private repair', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const home = mkdtempSync(join(tmpdir(), 'jobber-hermes-settings-'));
  const file = join(home, 'config.json');
  const env = { ...process.env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home };
  delete env.JOBBER_HERMES_SECRET;
  const { fileURLToPath } = await import('node:url');
  const setup = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/jobber.mjs', import.meta.url)), ...setupArgs], { env, encoding: 'utf8' });
  assert.equal(setup.status, 0, setup.stderr);
  const config = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), notifications: { destination: selected } });
  writeFileSync(file, config);
  const run = (...args) => spawnSync(process.execPath, ['scripts/jobber.mjs', 'setup', ...args], {
    env, encoding: 'utf8', input: 'local-authored-signing-key',
  });
  const missing = run('--json');
  assert.equal(missing.status, 0, missing.stderr);
  assert.match(JSON.parse(missing.stdout).destinations[0].next, /JOBBER_HERMES_SECRET/);
  const repair = run('--credential', 'JOBBER_HERMES_SECRET', '--stdin');
  assert.equal(repair.status, 0, repair.stderr);
  const configured = run('--json');
  assert.equal(configured.status, 0, configured.stderr);
  assert.equal(JSON.parse(configured.stdout).destinations[0].delivery, 'configured, unverified');
  assert.equal((repair.stdout + configured.stdout).includes('local-authored-signing-key'), false);
  assert.equal(readFileSync(file, 'utf8'), config);
});
