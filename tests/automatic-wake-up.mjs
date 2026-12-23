import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'eve/client';
import { databaseOperation } from '../scripts/postgres.mjs';
import { createStorage, queue, schedulerDatabaseUri } from '../scheduling/runtime.mjs';

// A passive observer only. The managed worker owns cron, claim and completion.
// See scheduling/RUNTIME.md for what the three independent outcomes establish.
async function observe(runtime, check) {
  const { uri } = databaseOperation(runtime.postgres.configuration, 'connection');
  const store = createStorage(schedulerDatabaseUri(uri), {
    applicationName: 'automatic-run-check', schedule: false, supervise: false, migrate: false,
  });
  try {
    await store.boss.start();
    const jobs = task => store.boss.findJobs(queue, { key: 'automatic/' + task.scheduleId });
    return await check(jobs);
  } finally { await store.close(); }
}

function records(path, event) {
  return readFileSync(path, 'utf8').split('\n').filter(line => line.startsWith('{'))
    .map(line => { try { return JSON.parse(line); } catch { return null; } })
    .filter(row => row?.event === event);
}

async function admitted(client, admission, job, task, actor) {
  assert.equal(admission.scheduleId, job.data.scheduleId);
  const session = client.sessions.attach(admission.sessionId);
  const stream = [];
  for (let i = 0; i < 100; i++) {
    for await (const event of session.stream({ follow: false })) stream.push(event);
    if (stream.some(event => event.type === 'turn.settled')) break;
    await delay(100);
  }
  const read = type => stream.find(event => event.type === type)?.data;
  assert.ok(read('turn.started'));
  assert.equal(read('delivery.consumed').deliveryId, admission.deliveryId);
  assert.equal(read('delivery.consumed').parts[0].text, task);
  assert.equal(read('turn.settled').outcome, 'cancelled');
  assert.ok(!stream.some(event => event.type.startsWith('model.')));
  const context = stream.find(event => event.type === 'data.emitted' && event.data.kind === 'task-notification-context').data.value;
  assert.equal(context.session.schedule.occurrenceId, job.id);
  assert.equal(context.session.schedule.instance, job.data.record.name);
  assert.equal(context.channel.metadata.notification.mode, 'dynamic');
  for (const key of ['principalType', 'authenticator', 'issuer', 'principalId', 'subject'])
    assert.equal(context.session.caller[key], actor[key]);
  return { admission, actor: actor.authenticator, stream: stream.map(event => event.type), outcome: read('turn.settled').outcome };
}

export async function automaticWakeUp({ startup, phone, otherPassword, events, control, phoneControl, daily, other, disconnect }) {
  assert.ok(startup.connections.some(item => item.channel === 'linq'));
  const first = startup.dailyWakeUp.schedule;
  const one = await control({ action: 'create', name: 'saved-search', expression: { type: 'delay', minutes: 2 },
    payload: { task: 'Review my saved search.' } });
  const pending = await observe(startup, async jobs => (await jobs(one))[0]);
  assert.equal(pending.data.payload.envelope.principal.authenticator, 'http-basic');
  const due = pending.startAfter;
  const cron = { type: 'cron', cron: due.getUTCMinutes() + ' ' + due.getUTCHours() + ' * * *', timezone: 'UTC' };
  const editedTask = 'Review newly listed jobs against my updated preferences.';
  const heartbeatTask = 'Recheck the saved search for material changes.';
  const edited = await phoneControl({ action: 'update', name: one.name, payload: { task: editedTask } });
  assert.equal(edited.scheduleId, one.scheduleId);
  const heartbeat = await phoneControl({ action: 'update', name: first.name, expression: cron, payload: { task: heartbeatTask } });
  assert.equal(heartbeat.scheduleId, first.scheduleId);
  const unsupported = await control({ action: 'update', name: first.name, expression: { ...cron, jitter: 1 } });
  assert.match(unsupported.rejected, /jitter is not supported/);
  const denied = await other({ action: 'create', name: 'other-account', expression: one.expression, payload: { task: 'Check my search.' } });
  const before = await observe(startup, async jobs => {
    assert.deepEqual(await jobs(heartbeat), []);
    const [job] = await jobs(edited);
    assert.equal(job.id, pending.id);
    assert.equal(job.data.payload.envelope.principal.principalId, phone.principalId);
    return job;
  });
  events.push({ stage: 'before-disconnect', job: before.id, due, heartbeat: heartbeat.scheduleId });
  const current = await disconnect();
  assert.equal(current.postgres.dataDirectory, startup.postgres.dataDirectory);
  assert.notEqual(current.scheduler.process.pid, startup.scheduler.process.pid);
  assert.deepEqual(current.connections.map(item => item.channel), ['terminal']);
  assert.deepEqual(current.dailyWakeUp.schedule, heartbeat);
  assert.equal(current.dailyWakeUp.nextRun, due.toISOString());
  for (const [schedule, task] of [[edited, editedTask], [heartbeat, heartbeatTask]]) {
    const read = await daily(schedule.name);
    assert.deepEqual(read.schedule, schedule);
    assert.equal(read.task.task, task);
  }

  const tasks = [edited, heartbeat, denied];
  const settled = await observe(current, async jobs => {
    assert.deepEqual(await jobs(heartbeat), []);
    const [job] = await jobs(edited);
    assert.equal(job.id, before.id);
    assert.deepEqual(job.data, before.data);
    assert.equal(job.startedOn, null);
    assert.ok(Date.now() < due.getTime(), 'Restart missed the automatic qualification window.');
    await delay(due.getTime() - Date.now());
    // Leave two default cron-check intervals for the worker and native settlement.
    while (Date.now() < due.getTime() + 60_000) {
      const rows = await Promise.all(tasks.map(jobs));
      if (rows.every(group => group.length === 1 && group[0].state === 'completed')) return rows.flat();
      await delay(1000);
    }
    assert.fail('Expected one completed automatic job per task. Inspect scheduler.log.');
  });
  assert.equal(settled[0].id, before.id);
  const returns = records(current.scheduler.log, 'scheduler.delivery.returned');
  const admissions = records(current.eve.log, 'schedule.session.admitted');
  const client = new Client({ baseUrl: current.eve.url, auth: { basic: { username: 'probe-phone', password: otherPassword } } });
  for (const [i, job] of settled.entries()) {
    const expected = tasks[i] === denied ? 'rejected' : 'dispatched';
    assert.equal(job.data.mode, 'automatic');
    assert.equal(job.retryCount, 0);
    assert.equal(job.output.status, expected);
    assert.deepEqual(returns.filter(row => row.id === job.id).map(row => row.status), [expected]);
    const matching = admissions.filter(row => row.occurrenceId === job.id);
    assert.equal(matching.length, expected === 'rejected' ? 0 : 1);
    const summary = { stage: 'automatic', id: job.id, scheduleId: tasks[i].scheduleId, started: job.startedOn,
      result: job.output, retryCount: job.retryCount };
    if (expected === 'dispatched') Object.assign(summary, await admitted(client, matching[0], job, [editedTask, heartbeatTask][i], phone));
    else assert.match(job.output.reason, /no longer authorized/);
    events.push(summary);
  }
}
