import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'jobber-phone-setup-'));
process.env.JOBBER_HOME = home;
for (const key of Object.keys(process.env)) {
  if (/^(JOBBER_)?LINQ_/.test(key)) delete process.env[key];
}
after(() => rmSync(home, { recursive: true, force: true }));
const { inspectLinqSetup, prepareLinqSetup } = await import('../scripts/linq-setup.mjs');

test('inspecting or retrying incomplete phone setup leaves enrollment and services untouched', async () => {
  const inspected = await inspectLinqSetup();
  assert.deepEqual(inspected.missing, ['LINQ_API_KEY', 'JOBBER_LINQ_OWNER_PHONE']);
  assert.equal(inspected.ready, false);
  assert.deepEqual(await prepareLinqSetup(), inspected);
  assert.deepEqual(readdirSync(home), []);
});

test('setup preserves a manually managed subscription and conceals private inputs', async () => {
  process.env.LINQ_WEBHOOK_SECRET = 'private input from a manual listener';
  try {
    const result = await prepareLinqSetup();
    assert.equal(result.ready, false);
    assert.match(result.next, /manual listener/);
    assert.equal(JSON.stringify(result).includes(process.env.LINQ_WEBHOOK_SECRET), false);
    assert.deepEqual(readdirSync(home), []);
  } finally { delete process.env.LINQ_WEBHOOK_SECRET; }
});

test('incomplete phone or line input never triggers discovery', async () => {
  process.env.LINQ_API_KEY = 'private local input';
  process.env.JOBBER_LINQ_OWNER_PHONE = 'local number';
  process.env.JOBBER_LINQ_LINE = 'another incomplete number';
  try {
    const result = await inspectLinqSetup();
    assert.deepEqual(result.missing, ['JOBBER_LINQ_OWNER_PHONE', 'JOBBER_LINQ_LINE']);
    assert.match(result.next, /country code/);
    for (const key of ['LINQ_API_KEY', ...result.missing]) assert.equal(JSON.stringify(result).includes(process.env[key]), false);
    assert.deepEqual(await prepareLinqSetup(), result);
  } finally {
    delete process.env.LINQ_API_KEY;
    delete process.env.JOBBER_LINQ_OWNER_PHONE;
    delete process.env.JOBBER_LINQ_LINE;
  }
});

test('private enrollment instructions cannot be printed to captured agent output', () => {
  const result = spawnSync(process.execPath, ['scripts/linq-setup.mjs'], {
    env: { JOBBER_HOME: home }, encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /your own terminal/);
});

test('an unconfigured home has no ready phone receiver and requires no listener', async () => {
  const { linqReadiness, managedEnrollment } = await import('../scripts/linq-setup.mjs');
  assert.equal(managedEnrollment(null), null);
  const result = await linqReadiness();
  assert.equal(result.ready, false);
  assert.match(result.next, /setup/);
  assert.deepEqual(readdirSync(home), []);
});

test('a configured owner alone never authorizes registration, and manual credentials keep separate ownership', async () => {
  const { managedEnrollment } = await import('../scripts/linq-setup.mjs');
  const configured = { ownerId: 'setup-owner', line: '+15555550101' };
  assert.throws(() => managedEnrollment(configured), /repeat npm run setup/);
  process.env.LINQ_WEBHOOK_SECRET = 'manual user input';
  try { assert.equal(managedEnrollment(configured), null); }
  finally { delete process.env.LINQ_WEBHOOK_SECRET; }
});

test('the shared status command can inspect a fresh terminal home without creating a phone receiver', async () => {
  const { status } = await import('../scripts/runtime.mjs');
  const current = await status();
  assert.equal(current.state, 'stopped');
  assert.equal(current.listener, undefined);
  assert.deepEqual(readdirSync(home), []);
});

test('a manual webhook can select an existing conversation without a verification text', () => {
  process.env.LINQ_WEBHOOK_SECRET = 'kept private';
  process.env.LINQ_API_KEY = 'private API input';
  process.env.JOBBER_LINQ_OWNER_PHONE = '+12025550123';
  try {
    const result = inspectLinqSetup();
    assert.deepEqual(result.missing, []);
    assert.match(result.next, /manual webhook/);
    assert.match(result.next, /direct conversation/);
    assert.deepEqual(readdirSync(home), []);
  } finally {
    delete process.env.LINQ_WEBHOOK_SECRET;
    delete process.env.LINQ_API_KEY;
    delete process.env.JOBBER_LINQ_OWNER_PHONE;
  }
});
