import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { processIdentity } from '../scripts/process-identity.mjs';

const moduleUrl = new URL('../scripts/process-identity.mjs', import.meta.url).href;
function inspect(operation, input, timezone, locale = 'C') {
  return spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { processIdentity, ownedProcess } = await import(process.argv[1]);
    const input = JSON.parse(process.argv[3]);
    const before = JSON.stringify({ TZ: process.env.TZ, LC_ALL: process.env.LC_ALL });
    const result = process.argv[2] === 'capture'
      ? processIdentity(input)
      : ownedProcess(input, 'owned-process-regression');
    assertEnvironment();
    console.log(JSON.stringify(result));
    function assertEnvironment() {
      if (before !== JSON.stringify({ TZ: process.env.TZ, LC_ALL: process.env.LC_ALL }))
        throw new Error('Identity read changed the calling environment.');
    }
  `, moduleUrl, operation, JSON.stringify(input)], {
    env: { ...process.env, TZ: timezone, LC_ALL: locale }, encoding: 'utf8',
  });
}
function value(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
async function ownedChild(t) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  t.after(async () => {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
    assert.equal(processIdentity(child.pid), null);
    t.diagnostic(`Owned child ${child.pid} exited; native ps confirms absent.`);
  });
  return child;
}

test('owned process identity remains valid when the inspecting timezone changes', async t => {
  const child = await ownedChild(t);
  const identity = value(inspect('capture', child.pid, 'America/Mexico_City'));
  t.diagnostic(JSON.stringify({ capturedIn: 'America/Mexico_City', identity }));
  const checked = value(inspect('check', identity, 'America/New_York'));
  assert.deepEqual(checked, identity);
  assert.deepEqual(value(inspect('capture', child.pid, 'Asia/Tokyo', 'fr_FR.UTF-8')), identity);
});

test('legacy native identity needs its verified original timezone and is not rewritten', async t => {
  const child = await ownedChild(t);
  const canonical = value(inspect('capture', child.pid, 'Asia/Tokyo'));
  const native = spawnSync('ps', ['-p', String(child.pid), '-o', 'lstart='], {
    env: { ...process.env, TZ: 'America/Mexico_City', LC_ALL: 'C' }, encoding: 'utf8',
  });
  assert.equal(native.status, 0, native.stderr);
  const { startTimeZone, ...legacy } = canonical;
  legacy.startedAt = native.stdout.trim();
  const original = structuredClone(legacy);
  t.diagnostic(JSON.stringify({ legacy, canonical }));
  assert.deepEqual(value(inspect('check', legacy, 'America/Mexico_City')), legacy);
  const changedTimezone = inspect('check', legacy, 'America/New_York');
  assert.equal(changedTimezone.status, 1);
  assert.match(changedTimezone.stderr, /Cannot verify ownership.*legacy local-time receipt/);
  assert.deepEqual(legacy, original);
  assert.deepEqual(value(inspect('check', canonical, 'America/New_York')), canonical);
});

test('different real group or start identities still fail ownership verification', async t => {
  const first = await ownedChild(t);
  const firstIdentity = value(inspect('capture', first.pid, 'America/Mexico_City'));
  // Native lstart has one-second precision. Separate actual launches so both
  // identity checks can be exercised independently without invented timestamps.
  await new Promise(resolve => setTimeout(resolve, 1100));
  const second = await ownedChild(t);
  const secondIdentity = value(inspect('capture', second.pid, 'America/New_York'));
  assert.notEqual(firstIdentity.startedAt, secondIdentity.startedAt);
  assert.notEqual(firstIdentity.group, secondIdentity.group);
  for (const mismatch of [
    { ...firstIdentity, group: secondIdentity.group },
    { ...secondIdentity, startedAt: firstIdentity.startedAt },
  ]) {
    const checked = inspect('check', mismatch, 'Asia/Tokyo');
    assert.equal(checked.status, 1);
    assert.match(checked.stderr, /belongs to a different process.*will not be signalled/);
  }
  assert.deepEqual(value(inspect('check', firstIdentity, 'Asia/Tokyo')), firstIdentity);
  assert.deepEqual(value(inspect('check', secondIdentity, 'America/Mexico_City')), secondIdentity);
  t.diagnostic(JSON.stringify({ firstIdentity, secondIdentity, mismatchRejected: ['group', 'startedAt'] }));
});

test('a detached group still identifies its recorded worker when its launcher exits', async t => {
  const { groupMembers, processIdentity } = await import('../scripts/process-identity.mjs');
  const child = spawn(process.execPath, ['-e', `
    const worker = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
    console.log(worker.pid);
  `], { detached: true });
  const [line] = await once(child.stdout, 'data');
  const worker = processIdentity(Number(line.toString()));
  t.after(() => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    if (processIdentity(worker.pid)?.group === child.pid) process.kill(worker.pid, 'SIGTERM');
  });
  const leader = processIdentity(child.pid);
  assert.equal(leader.pid, worker.group);
  const members = groupMembers(leader);
  assert.ok(members.some(item => item.pid === worker.pid && item.startedAt === worker.startedAt));
  child.kill('SIGKILL');
  await once(child, 'exit');
  assert.deepEqual(groupMembers(leader).map(item => item.pid), [worker.pid]);
});
