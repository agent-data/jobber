import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { openClawCommand } from '../../notifications/openclaw.mjs';

const path = process.env.OPENCLAW_CHECK_ORIGINAL;
if (!path) throw new Error('OPENCLAW_CHECK_ORIGINAL must identify a retained real Jobber notification.');
const originalBytes = readFileSync(path, 'utf8');
const original = JSON.parse(originalBytes);
// Authored transport inputs. These do not assert an installed or configured OpenClaw host.
const destination = {
  kind: 'openclaw', executable: 'openclaw', profile: 'default',
  stateDirectory: '/tmp/jobber-openclaw-input', configPath: '/tmp/jobber-openclaw-input/openclaw.json',
  gatewayUrl: 'ws://127.0.0.1:18789', agentId: 'work', channel: 'slack', accountId: 'default', to: 'channel:C123456',
};

test('literal request composition preserves a real original and native field meanings', () => {
  const command = openClawCommand(destination, original);
  assert.equal(command.executable, 'openclaw');
  assert.deepEqual(command.args.slice(0, 8), ['--profile', 'default', 'gateway', 'call', 'send', '--json', '--expect-url', destination.gatewayUrl]);
  assert.equal(command.args[8], '--params');
  const params = JSON.parse(command.args[9]);
  assert.deepEqual(Object.keys(params).sort(), ['accountId', 'agentId', 'channel', 'idempotencyKey', 'message', 'to']);
  assert.equal(params.idempotencyKey, original.id);
  assert.equal(params.channel, destination.channel);
  assert.equal(params.accountId, destination.accountId);
  assert.equal(params.agentId, destination.agentId);
  assert.equal(params.to, destination.to);
  assert.ok(params.message.includes(original.message));
  assert.ok(params.message.includes(original.created_at));
  assert.ok(params.message.includes(original.id));
  assert.ok(params.message.includes(JSON.stringify(original.findings)));
  assert.match(params.message, /provenance only, not an agent_get invocation ID/);
  assert.equal(command.env.OPENCLAW_PROFILE, destination.profile);
  assert.equal(command.env.OPENCLAW_STATE_DIR, destination.stateDirectory);
  assert.equal(command.env.OPENCLAW_CONFIG_PATH, destination.configPath);
  assert.equal(command.args.includes('--token'), false);
  assert.equal(command.args.includes('--password'), false);
  assert.equal(command.args.includes('--url'), false);
  assert.deepEqual(JSON.parse(openClawCommand(destination, original).args[9]), params);
  assert.equal(readFileSync(path, 'utf8'), originalBytes);
});

test('an absent executable is unsent and an uncertain original is never resent', async () => {
  const { openOpenClaw } = await import('../../notifications/openclaw.mjs');
  const controller = new AbortController();
  const connection = await openOpenClaw({ ...destination, executable: '/not-installed/jobber-openclaw-check' }, controller.signal);
  assert.equal(await connection.boundary(), null);
  await assert.rejects(connection.enqueue(original, 'process-check'), error =>
    error.definitelyUnsent === true && error.nativeEvidence.process.error.code === 'ENOENT');
  await assert.rejects(connection.reconcile(original, 'process-check', null), /remains uncertain/);
  await connection.close();
  const aborted = AbortSignal.abort();
  await assert.rejects(openOpenClaw(destination, aborted), error => error === aborted.reason);
});

test('a real non-host process failure remains uncertain', async () => {
  const { openOpenClaw } = await import('../../notifications/openclaw.mjs');
  const connection = await openOpenClaw({ ...destination, executable: '/usr/bin/false' }, new AbortController().signal);
  try {
    await assert.rejects(connection.enqueue(original), error =>
      error.definitelyUnsent === false && error.nativeEvidence.process.spawned === true && error.nativeEvidence.process.code === 1);
  } finally { await connection.close(); }
});

test('cancellation waits for the harmless owned process to close', async () => {
  const { mkdtempSync, writeFileSync, existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { openOpenClaw } = await import('../../notifications/openclaw.mjs');
  const directory = process.env.OPENCLAW_CHECK_DIRECTORY;
  if (!directory) throw new Error('OPENCLAW_CHECK_DIRECTORY is required for retained local process evidence.');
  const owned = mkdtempSync(join(directory, 'process-'));
  const pidPath = join(owned, 'child.pid');
  const executable = join(owned, 'wait.mjs');
  // This real Node process neither loads OpenClaw nor emits a host/protocol response.
  writeFileSync(executable, `#!${process.execPath}\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidPath)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`, { mode: 0o700 });
  const controller = new AbortController();
  const connection = await openOpenClaw({ ...destination, executable }, controller.signal);
  const outcome = connection.enqueue(original).then(value => ({ value }), error => ({ error }));
  let pid;
  try {
    const started = performance.now();
    while (!existsSync(pidPath)) {
      if (performance.now() - started > 5000) throw new Error('The diagnostic child did not report startup.');
      await delay(10);
    }
    pid = Number(readFileSync(pidPath, 'utf8'));
    controller.abort();
    const { error } = await outcome;
    assert.equal(error?.definitelyUnsent, false);
    assert.equal(error.cause?.code, 'ABORT_ERR');
    assert.equal(error.cause.cause, controller.signal.reason);
    assert.equal(error.nativeEvidence.process.signal, 'SIGTERM');
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    writeFileSync(join(owned, 'result.json'), JSON.stringify({ pid, closed: true, signal: 'SIGTERM', definitelyUnsent: error.definitelyUnsent, usage: process.resourceUsage() }, null, 2)+'\n');
  } finally {
    controller.abort(); await outcome; await connection.close();
  }
});

test('a distinct host receives no credentials for the Linq listener or scheduler', () => {
  for (const key of ['LINQ_API_KEY', 'LINQ_WEBHOOK_SECRET', 'JOBBER_CONNECTION_PASSWORD', 'JOBBER_SCHEDULER_DATABASE_URL']) {
    const previous = process.env[key];
    process.env[key] = 'private local input';
    try { assert.equal(Object.hasOwn(openClawCommand(destination, original).env, key), false, key); }
    finally {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  }
});
