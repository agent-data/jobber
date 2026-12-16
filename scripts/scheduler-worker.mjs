import { writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createStorage, queue, requiredRuntime } from '../scheduling/runtime.mjs';
import { startNotifications } from '../notifications/worker.mjs';
import { runtimeNotifications } from '../notifications/destination.mjs';

const receipt = join(requiredRuntime('JOBBER_HOME'), `scheduler-worker.${process.pid}.json`);
function record(state, error) {
  const temporary = receipt + '.tmp';
  writeFileSync(temporary, JSON.stringify({ pid: process.pid, state, at: new Date().toISOString(),
    ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}) }) + '\n', { mode: 0o600 });
  renameSync(temporary, receipt);
}
function event(type, value) { console.info(JSON.stringify({ at: new Date().toISOString(), event: type, ...value })); }
const store = createStorage(requiredRuntime('JOBBER_SCHEDULER_DATABASE_URL'), {
  applicationName: 'jobber-schedules-worker', schedule: true, supervise: true, migrate: false,
});
let closing;
async function stop() {
  if (!closing) closing = (async () => {
    record('stopping');
    await store.close();
    record('closed');
    event('scheduler.closed', { pid: process.pid });
  })();
  return closing;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  stop().catch(error => { record('failed', error); console.error(error); process.exitCode = 1; });
});
record('starting');
try {
  await store.boss.start();
  await startNotifications(store, runtimeNotifications(), event);
  await store.boss.work(queue, { includeMetadata: true }, async ([job]) => {
    event('scheduler.delivery.started', { id: job.id, retryCount: job.retryCount, retryLimit: job.retryLimit });
    const response = await fetch(requiredRuntime('JOBBER_SCHEDULER_BASE_URL') + '/eve/v1/schedules/deliver', {
      method: 'POST', headers: { 'content-type': 'application/json',
        authorization: 'Basic ' + Buffer.from('jobber-local:' + requiredRuntime('JOBBER_CONNECTION_PASSWORD')).toString('base64') },
      body: JSON.stringify({ id: job.id }),
    });
    if (!response.ok) throw new Error(`Schedule delivery HTTP ${response.status}: ${await response.text()}`);
    const result = await response.json();
    if (!['dispatched', 'rejected'].includes(result.status)) throw new Error('Unknown Eve schedule delivery result.');
    event('scheduler.delivery.returned', { id: job.id, retryCount: job.retryCount, ...result });
    return result;
  });
  record('ready');
} catch (error) {
  record('failed', error);
  try { await store.close(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Scheduler startup and cleanup failed.'); }
  throw error;
}
