import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const suiteHome = mkdtempSync(join(tmpdir(), 'jobber-listener-private-'));
process.env.JOBBER_HOME = suiteHome;
test.after(() => rmSync(suiteHome, { recursive: true, force: true }));

test('the base installation loads the native Eve channel without the Linq CLI', async () => {
  const { linqChannel } = await import('eve/channels/linq');
  assert.equal(typeof linqChannel, 'function');
  assert.throws(() => import.meta.resolve('@linqapp/cli/package.json'), { code: 'ERR_MODULE_NOT_FOUND' });
});

test('a missing Linq CLI offers software review before taking listener ownership', async () => {
  const { startLinqListener } = await import('../scripts/linq-listener.mjs');
  const before = readdirSync(suiteHome);
  await assert.rejects(startLinqListener(suiteHome, 'http://127.0.0.1:3000', '+15555550101', assert.fail), error => {
    assert.match(error.message, /Linq CLI.*npm run --silent setup -- --json --software-only --feature linq-listener/s);
    // This launch evidence survives software-only repair until the next start.
    assert.match(error.startupIssue, /failed.*startup.*npm run stop.*npm run start.*npm run status/);
    assert.doesNotMatch(error.startupIssue, /missing|needs repair|--install/);
    return true;
  });
  assert.deepEqual(readdirSync(suiteHome), before);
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

test('a disconnected Linq account cannot leak its environment to an Eve launch', async () => {
  const { defaults, eveEnvironment } = await import('../scripts/settings.mjs');
  const keys = ['LINQ_API_KEY', 'LINQ_WEBHOOK_SECRET', 'LINQ_API_KEY_work', 'LINQ_WEBHOOK_SECRET_work',
    'LINQ_API_V3_API_KEY', 'LINQ_API_V3_CUSTOM_HEADERS', 'JOBBER_LINQ_OWNER_PHONE_work'];
  for (const name of keys) process.env[name] = 'private local input';
  try {
    const environment = eveEnvironment(defaults().hindsight);
    for (const name of keys) assert.ok(!environment[name], name);
  } finally {
    for (const name of keys) delete process.env[name];
  }
});

test('credentials for other configured receivers stay separate when Linq is unavailable', async () => {
  const { schedulerEnvironment } = await import('../scripts/service-environment.mjs');
  const { notificationSettings } = await import('../notifications/destination.mjs');
  const notifications = notificationSettings({ destinations: [{
    kind: 'openclaw-action', destinationId: 'local-action', webhookUrl: 'http://127.0.0.1:3000/hooks/selected',
    secretEnv: 'PRIVATE_RECEIVER_KEY',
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
