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

test('private settings require the signing secret and never return its value', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const home = mkdtempSync(join(tmpdir(), 'jobber-hermes-settings-'));
  const file = join(home, 'config.json');
  const entry = new URL('../scripts/settings.mjs', import.meta.url).href;
  const env = { ...process.env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home };
  delete env.JOBBER_HERMES_SECRET;
  const { fileURLToPath } = await import('node:url');
  const setup = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/jobber.mjs', import.meta.url)), ...setupArgs], { env, encoding: 'utf8' });
  assert.equal(setup.status, 0, setup.stderr);
  const config = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), notifications: { destination: selected } });
  writeFileSync(file, config);
  const run = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { settings } from ${JSON.stringify(entry)}; console.log(JSON.stringify(settings().values.notifications));`], { env, encoding: 'utf8' });
  const missing = run();
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /JOBBER_HERMES_SECRET/);
  writeFileSync(join(home, '.env'), 'JOBBER_HERMES_SECRET=local-authored-signing-key\n', { mode: 0o600 });
  const configured = run();
  assert.equal(configured.status, 0, configured.stderr);
  assert.deepEqual(JSON.parse(configured.stdout).destination, selected);
  assert.equal(configured.stdout.includes('local-authored-signing-key'), false);
  assert.equal(readFileSync(file, 'utf8'), config);
});
