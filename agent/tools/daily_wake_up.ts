import { Client } from 'eve/client';
import { defineTool } from 'eve/tools';
import { schedules } from 'eve/schedules';
import { legacyTask, taskScope } from '../lib/heartbeat';
import { z } from 'zod';
import { PgBoss } from 'pg-boss';
import tasks from '../schedules/tasks';
import { config, requiredEnvironment } from '../lib/config';
import { localOwner, localUsername } from '../lib/local-auth';
import prompt from '../lib/prompts/daily-wake-up.md?raw';
import { initializeDailyWakeUp, readDailyWakeUpOwnership } from '../../scheduling/daily-wake-up.mjs';

import { taskPayload } from '../../scheduling/runtime.mjs';
import { MissingNotificationPreferences, readTaskPayload } from '../lib/task-notification';

// Native inspection owns fixed identity/source paths; never parse or execute an
// authored file to infer a compiled handler's policy. See NOTIFICATION-POLICY.md.
async function authoredSchedule(name: string, signal: AbortSignal) {
  const info = await new Client({
    baseUrl: `http://127.0.0.1:${requiredEnvironment('PORT')}`,
    auth: { basic: { username: localUsername, password: requiredEnvironment('JOBBER_CONNECTION_PASSWORD') } },
  }).info({ signal });
  const schedule = info.schedules.find(candidate => candidate.name === name);
  return schedule ? { kind: 'authored', status: 'authored', name, schedule, observedAt: new Date().toISOString() } : null;
}

export default defineTool({
  description: 'Use heartbeat to identify the built-in check. Use get with the exact name for current task text and notification setting. Get falls back to the registered fixed definition on a miss. Specify kind authored for nested fixed names or kind task for dynamic tasks only. The registration describes the running build. Initialize is reserved for startup. Verify changes by reading the same name and ID again after approval and completion. A miss cannot prove removal.',
  inputSchema: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('initialize') }),
    z.object({ operation: z.literal('heartbeat') }),
    z.object({ operation: z.literal('get'), name: z.string(), kind: z.enum(['task', 'authored']).optional() }),
  ]),
  async execute(input, ctx) {
    const unknown = { kind: 'task', status: 'unverified', schedule: null, task: null, nextRun: null };
    const caller = ctx.session.auth.current;
    if (input.operation === 'initialize' && (!localOwner(caller) || caller?.attributes.heartbeatRoute !== 'initialize'))
      return { ...unknown, reason: 'Only authenticated startup can initialize the heartbeat. Use heartbeat to inspect it.' };
    if (!taskScope(ctx)) return unknown;
    if (input.operation === 'get' && input.kind === 'authored') {
      return await authoredSchedule(input.name, ctx.abortSignal) ?? { kind: 'authored', status: 'not_registered', name: input.name };
    }
    const client = await schedules(tasks);
    let original = input.operation === 'get' ? { name: input.name }
      : await readDailyWakeUpOwnership(() => client.list({ limit: 1 }),
          input.operation === 'initialize' ? legacyTask : undefined)
        ?? null;
    // Preserve existing and removed schedules. Only a first creation can
    // require guidance. Return the repair before Eve redacts tool errors.
    if (!original && input.operation === 'initialize') {
      try {
        original = await initializeDailyWakeUp(() => client.create({
          name: 'daily-wake-up',
          expression: { type: 'cron', cron: '0 */4 * * *', timezone: config.scheduling.timezone },
          payload: { task: prompt, notification: { mode: 'dynamic' } },
        }));
      } catch (error) {
        if (!(error instanceof MissingNotificationPreferences)) throw error;
        return { ...unknown, code: error.code, reason:
          `Heartbeat was not created. Restore the owner’s notification guidance in ${error.path}, then run npm run stop and npm run start.` };
      }
    }
    if (!original) return unknown;
    const schedule = await client.get(original.name);
    if ('scheduleId' in original && schedule && (schedule.name !== original.name || schedule.scheduleId !== original.scheduleId))
      return unknown;
    if (!schedule && input.operation === 'get' && input.kind === undefined) {
      const authored = await authoredSchedule(input.name, ctx.abortSignal);
      if (authored) return authored;
    }
    const payload = schedule && input.operation !== 'heartbeat' ? await taskPayload(schedule.scheduleId) : null;
    // A concurrent removal can race the second, ID-bound content lookup.
    if (schedule && input.operation !== 'heartbeat' && payload === null) return unknown;
    const prepared = payload === null ? null : readTaskPayload(payload);
    const task = prepared && { task: prepared.task, notification: prepared.notification };
    const observedAt = new Date();
    const nextRun = schedule?.state === 'active' && schedule.expression.type === 'cron'
      ? new PgBoss({}).previewSchedule(schedule.expression.cron, {
        tz: schedule.expression.timezone, from: observedAt, count: 1,
      })[0]?.toISOString() ?? null : null;
    const removed = 'removedAt' in original && original.removedAt;
    return { kind: 'task', status: schedule?.state ?? (removed ? 'removed' : 'unverified'), name: original.name,
      removedScheduleId: removed && 'scheduleId' in original ? original.scheduleId : undefined,
      schedule, task, origin: prepared?.origin, observedAt: observedAt.toISOString(), nextRun,
      nextRunLocal: schedule?.state === 'active' && schedule.expression.type === 'single'
        ? { at: schedule.expression.at, timezone: schedule.expression.timezone ?? 'UTC' } : null };
  },
});
