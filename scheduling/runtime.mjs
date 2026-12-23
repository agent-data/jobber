import { PgBoss } from 'pg-boss';
import { Pool } from 'pg';
import { pgBossScheduleProvider, validateScheduleExpression } from './pgboss.mjs';
import { runtimeNotifications } from '../notifications/destination.mjs';
import { notificationStore } from '../notifications/store.mjs';
import { isDailyWakeUpInitialization, captureDailyWakeUpOwnership } from './daily-wake-up.mjs';

export const queue = 'eve.occurrence';
export function schedulerDatabaseUri(uri) { const url = new URL(uri); url.pathname = '/jobber_scheduler'; return url.href; }
export function requiredRuntime(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Start Jobber through its normal runtime.`);
  return value;
}
// Each owner uses one caller-owned pool. pg-boss does not close supplied adapters.
// Contracts and shutdown limits: ./RUNTIME.md. No connection occurs at import time.
export function createStorage(uri, { applicationName, schedule, supervise, migrate }) {
  const pool = new Pool({ connectionString: uri, application_name: applicationName });
  const boss = new PgBoss({ db: { executeSql: (text, values) => pool.query(text, values) }, schedule, supervise, migrate });
  pool.on('error', error => { throw error; });
  boss.on('error', error => { throw error; });
  const adapter = pgBossScheduleProvider({ boss, pool, queue });
  const notifications = notificationStore({ boss, pool });
  return { boss, pool, adapter, notifications,
    async close() { try { await boss.stop(); } finally { await pool.end(); } },
  };
}
export async function prepareScheduler(uri) {
  const store = createStorage(uri, { applicationName: 'jobber-schedules-prepare', schedule: false, supervise: false, migrate: true });
  try {
    await store.boss.start();
    await store.boss.createQueue(queue, { policy: 'exclusive' });
    await store.adapter.initialize();
    await store.notifications.initialize();
    return { queue, policy: (await store.boss.getQueue(queue)).policy };
  } finally { await store.close(); }
}
let producer;
async function storage() {
  if (!producer) {
    const store = createStorage(requiredRuntime('JOBBER_SCHEDULER_DATABASE_URL'), {
      applicationName: 'jobber-schedules-http', schedule: false, supervise: false, migrate: false,
    });
    producer = { store, ready: store.boss.start() };
  }
  await producer.ready;
  return producer.store;
}
/** @type {import('eve/schedules').ScheduleProvider} */
export const provider = Object.fromEntries(['create','get','list','update','enable','disable','invoke','delete']
  .map(method => [method, async (...args) => {
    const adapter=(await storage()).adapter;
    if (method === 'list') await captureDailyWakeUpOwnership(legacyTask => adapter.readDailyWakeUpOwnership(args[0], legacyTask));
    return method==='create'&&isDailyWakeUpInitialization()
      ? adapter.initializeDailyWakeUp(...args) : adapter.provider[method](...args);
  }]));
provider.kind = 'pg-boss';
provider.validateExpression = validateScheduleExpression;
export async function taskPayload(scheduleId) { return (await storage()).adapter.taskPayload(scheduleId); }
export async function validateNotificationDestination(ref) {
  const notifications = (await storage()).notifications;
  await notifications.destinations.resolve(ref, runtimeNotifications());
}
export async function schedulerReady() { return { queue, policy: (await (await storage()).boss.getQueue(queue)).policy }; }
export async function persistedDelivery(id) {
  const { adapter } = await storage();
  const job = await adapter.savedJob(id);
  return job ? { input: await adapter.delivery(job), finalAttempt: job.retryCount >= job.retryLimit } : null;
}
export async function verifyDelivery(input) { return (await storage()).adapter.verifyDelivery(input); }
export async function persistNotification(input) {
  const notifications = (await storage()).notifications;
  return notifications.persist({ ...input, resolveDestination: ref => notifications.destinations.resolve(ref, runtimeNotifications()) });
}
export async function listNotificationDestinations() { return (await storage()).notifications.destinations.list(runtimeNotifications()); }
export async function selectedLinqChat(selectionId) { return (await storage()).notifications.destinations.selectedLinqChat(selectionId); }
export async function observeLinqDestination(input) { return (await storage()).notifications.destinations.observeLinq(input); }
export async function latestAcceptedNotification(input) { return (await storage()).notifications.latestAccepted(input); }
export async function getNotification(input) { return (await storage()).notifications.get(input); }

export async function terminalBindings() { return (await storage()).notifications.destinations; }
export async function claimTerminal(id, attemptId, ownerId) { return (await storage()).notifications.claimTerminal(id, attemptId, ownerId); }
export async function terminalAdmission(id, attemptId, receipt) { return (await storage()).notifications.terminalAdmission(id, attemptId, receipt); }
export async function telegramAccess() { return (await storage()).notifications.destinations.telegram; }
