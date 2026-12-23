import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { Client } from 'eve/client';
import { checkHindsightLog } from './hindsight-startup-log.mjs';

// A disposable managed installation only. Startup runs the real scheduler.
// Use a fresh home and checkout, without provider credentials or enrollment.
const home = process.env.JOBBER_HOME;
assert.ok(home, 'Set JOBBER_HOME to a disposable directory before running this check.');

function run(operation) {
  const result = spawnSync(process.execPath, ['scripts/jobber.mjs', operation], { encoding: 'utf8' });
  assert.equal(result.status, 0, `${operation}: ${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

const status = () => JSON.parse(run('status'));
const pids = state => [state.eve, state.hindsight, state.postgres, state.scheduler].map(service => service.process.pid);

async function start(t, timezone) {
  const logPath = join(home, 'logs', 'hindsight.log');
  const offset = existsSync(logPath) ? statSync(logPath).size : 0;
  run('start');
  const current = status();
  assert.equal(current.state, 'ready');
  assert.equal(current.eve.healthy, true);
  for (const item of current.connections) {
    if (item.channel === 'mcp') assert.equal(item.url, current.eve.url + '/eve/v1/mcp');
    if (item.channel === 'a2a') assert.equal(item.url, current.eve.url + '/.well-known/agent-card.json');
  }
  assert.equal(current.hindsight.healthy, true);
  assert.equal(current.postgres.running, true);
  assert.equal(current.scheduler.lifecycle.state, 'ready');
  // A nested node --test can skip execution. Check only this launch's bytes here.
  await checkHindsightLog(current.hindsight.log, offset, current.postgres.port);
  const { status: state, schedule, nextRun, observedAt } = current.dailyWakeUp;
  assert.equal(state, 'active');
  assert.ok(schedule.scheduleId);
  assert.deepEqual(schedule.expression, { type: 'cron', cron: '0 */4 * * *', timezone });
  assert.ok(Date.parse(nextRun) > Date.parse(observedAt));
  t.diagnostic(JSON.stringify({ pids: pids(current), eve: current.eve.url, heartbeat: schedule.scheduleId,
    timing: schedule.expression, nextRun, databases: current.postgres.databases }));
  return current;
}

async function checkStopped(current) {
  const stopped = status();
  assert.equal(stopped.state, 'stopped');
  assert.ok(!stopped.connections.some(item => ['mcp', 'a2a'].includes(item.channel) && item.url));
  // No host executable is needed to refuse a stale port.
  const registration = spawnSync(process.execPath, ['scripts/setup-claude.mjs'], {
    encoding: 'utf8', env: { JOBBER_HOME: home, PATH: join(home, 'no-hosts') },
  });
  assert.notEqual(registration.status, 0);
  assert.match(registration.stderr, /No running local Jobber/);
  assert.equal(stopped.scheduler.lifecycle.state, 'closed');
  assert.equal(stopped.scheduler.connectionsRemaining, 0);
  assert.equal(stopped.shutdownErrors.length, 0);
  assert.equal(stopped.postgres.running, false);
  assert.equal(existsSync(join(current.postgres.dataDirectory, 'postmaster.pid')), false);
  for (const pid of pids(current)) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  for (const url of [current.eve.url, current.hindsight.url, `tcp://127.0.0.1:${current.postgres.port}`]) {
    const address = new URL(url);
    await new Promise((resolve, reject) => {
      const socket = createConnection({ host: address.hostname, port: Number(address.port) });
      socket.once('connect', () => { socket.end(); reject(new Error('Stopped service still accepts connections at ' + address.host)); });
      socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
    });
  }
}

// The terminal route verifies the saved binding and live admission on resume.
// A snapshot alone can still succeed for a stranded session.
async function terminalSession(baseUrl, sessionId) {
  const { password } = JSON.parse(readFileSync(join(home, 'connection.json'), 'utf8'));
  const authorization = 'Basic ' + Buffer.from('jobber-local:' + password).toString('base64');
  const response = await fetch(baseUrl + '/eve/v1/terminal/session', {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }), redirect: 'error',
  });
  assert.equal(response.status, 200);
  const { id } = await response.json();
  assert.ok(id);
  if (sessionId) assert.equal(id, sessionId);
  return new Client({ baseUrl, headers: { authorization } }).sessions.attach(id);
}

test('repeated start reuses managed services and a restart preserves the heartbeat and terminal session', async t => {
  assert.equal(status().state, 'stopped', 'Use a separate, stopped installation.');
  const { built, pendingBuild, credentials } = JSON.parse(run('config'));
  assert.equal(pendingBuild, false, 'Build the isolated checkout before starting this check.');
  assert.equal(built.hindsight.mode, 'managed');
  assert.ok(built.runtime.workflowData.startsWith(home + '/') && built.hindsight.pg0Home.startsWith(home + '/'));
  assert.ok(!built.linq && !built.notifications.destination && !Object.values(credentials).some(Boolean),
    'Use a disposable home and shell without provider keys or notification channels.');
  const config = readFileSync(join(home, 'config.json'), 'utf8');
  let restarted;
  try {
    const first = await start(t, built.scheduling.timezone);
    const denied = await fetch(`${first.eve.url}/eve/v1/info`);
    assert.equal(denied.status, 401, 'Native built routes must not admit anonymous callers.');
    const info = JSON.parse(run('remote-info'));
    assert.equal(info.kind, 'eve-agent-info');
    assert.equal(info.mode, 'production');
    assert.ok(info.tools.static.some(tool => tool.name === 'review_deep'));
    assert.equal(info.sandbox.provider, 'host');
    run('start');
    const reused = status();
    assert.equal(reused.state, 'ready');
    assert.deepEqual(pids(reused), pids(first));
    assert.deepEqual(reused.dailyWakeUp.schedule, first.dailyWakeUp.schedule);

    const session = await terminalSession(first.eve.url);
    const before = await session.snapshot();
    assert.equal(before.session.sessionId, session.id);
    assert.deepEqual(before.events, []);
    assert.ok(existsSync(join(first.workflowData, 'world.db')), 'The native session must be stored outside source.');
    const readyReceipt = readFileSync(first.scheduler.receipt);
    run('stop');
    await checkStopped(first);
    assert.ok(existsSync(first.workflowData), 'Stop must preserve native state.');

    restarted = await start(t, built.scheduling.timezone);
    assert.notEqual(restarted.eve.process.pid, first.eve.process.pid);
    assert.equal(restarted.workflowData, first.workflowData);
    assert.equal(restarted.postgres.dataDirectory, first.postgres.dataDirectory);
    assert.deepEqual(restarted.postgres.databases, first.postgres.databases);
    assert.deepEqual(restarted.memory, first.memory);
    assert.deepEqual(restarted.dailyWakeUp.schedule, first.dailyWakeUp.schedule);
    // A real earlier ready receipt cannot speak for this worker. Restore the
    // current record even when status incorrectly reports a healthy worker.
    const { receipt } = restarted.scheduler;
    renameSync(receipt, receipt + '.current');
    try {
      writeFileSync(receipt, readyReceipt, { flag: 'wx', mode: 0o600 });
      const stale = status();
      assert.equal(stale.scheduler.running, true);
      assert.equal(stale.state, 'incomplete');
      assert.equal(stale.scheduler.lifecycle, null);
    } finally { renameSync(receipt + '.current', receipt); }
    assert.equal(status().state, 'ready');
    const resumed = await terminalSession(restarted.eve.url, session.id);
    const after = await resumed.snapshot();
    assert.equal(after.session.sessionId, before.session.sessionId);
    assert.deepEqual(after.events, before.events);
    t.diagnostic(`Resumed idle terminal ${resumed.id} with ${after.events.length} events.`);
    await resumed.end();
  } finally {
    run('stop');
  }
  await checkStopped(restarted);
  assert.ok(readFileSync(join(home, 'config.json'), 'utf8') === config, 'Settings must survive both stops.');
});
