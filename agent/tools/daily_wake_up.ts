import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'eve/client';
import { defineTool } from 'eve/tools';
import { byPrincipal, schedules } from 'eve/schedules';
import { delegatedOwner, localOwner, ownerHeartbeat, personalTaskRead } from '../lib/heartbeat';
import { z } from 'zod';
import { PgBoss } from 'pg-boss';
import tasks from '../schedules/tasks';
import { config, requiredEnvironment } from '../lib/config';
import { localUsername } from '../lib/local-auth';
import prompt from '../prompts/daily-wake-up.md?raw';
import { initializeDailyWakeUp, readDailyWakeUpOwnership } from '../../scheduling/daily-wake-up.mjs';

import { taskPayload } from '../../scheduling/runtime.mjs';
import { readTaskPayload } from '../lib/task-notification';

// Native inspection owns fixed identity/source paths; never parse or execute an
// authored file to infer a compiled handler's policy. See NOTIFICATION-POLICY.md.
async function authoredSchedule(name: string, signal: AbortSignal) {
  const info = await new Client({
    baseUrl: `http://127.0.0.1:${requiredEnvironment('PORT')}`,
    auth: { basic: { username: localUsername, password: requiredEnvironment('JOBBER_CONNECTION_PASSWORD') } },
  }).info({ signal });
  const schedule = info.schedules.find(candidate => candidate.name === name);
  if (!schedule) return null;
  const backing = schedule.binding?.backing;
  const path = backing?.kind === 'filesystem' ? backing.sourcePath
    : schedule.owner.kind === 'application' ? join(info.agent.agentRoot, schedule.logicalPath) : null;
  let content: string | null = null;
  let error: { code: string; message: string } | null = null;
  if (path === null) error = { code: 'source_unavailable', message: 'Native inspection provides no local authored file for this definition.' };
  else {
    try { content = await readFile(path, { encoding: 'utf8', signal }); }
    catch (cause) {
      if (signal.aborted) throw cause;
      const failure = cause as NodeJS.ErrnoException;
      error = { code: failure.code ?? 'source_unreadable', message: failure.message };
    }
  }
  return { kind: 'authored', status: 'authored', name, schedule,
    authored: { path, content, error,
      guidance: 'This is current authored source, not a decoded running handler. Read its notification argument and any referenced source; defineSearchSchedule defaults to dynamic when omitted. To change the setting, edit this native file, rebuild, and restart through the normal lifecycle. Compiled timing above can differ from unbuilt edits. Authored registration does not establish that its clock is enabled or work completed.' },
    observedAt: new Date().toISOString() };
}

export default defineTool({
  description: 'Use heartbeat for the built-in wake-up by purpose. It returns current timing, state and unique name. Verify any change with heartbeat after the native operation finishes. A miss never proves removal. Initialize is reserved for startup. Get reads a dynamic task first, then an authored fixed definition. Use kind authored for fixed schedules, including nested names; its current source and edit path are separate from compiled timing. Use native schedule tools for dynamic tasks, source/build/restart for authored definitions. Initialization preserves edits, disabled state, and removal.',
  inputSchema: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('initialize') }),
    z.object({ operation: z.literal('heartbeat') }),
    z.object({ operation: z.literal('get'), name: z.string(), kind: z.enum(['task', 'authored']).optional() }),
  ]),
  async execute(input, ctx) {
    if (input.operation === 'get' && input.kind === 'authored') {
      return await authoredSchedule(input.name, ctx.abortSignal) ?? { kind: 'authored', status: 'not_registered', name: input.name };
    }
    const caller = ctx.session.auth.current;
    const local = localOwner(caller);
    const route = local ? caller?.attributes.heartbeatRoute : undefined;
    const unknown = { kind: 'task', status: 'unverified', schedule: null, task: null, nextRun: null };
    if (input.operation === 'initialize' && route !== 'initialize')
      return { ...unknown, reason: 'Only authenticated startup can initialize the heartbeat. Use heartbeat to inspect it.' };
    if (input.operation === 'heartbeat' && route !== 'inspect') {
      if (!local && !delegatedOwner(ctx)) return unknown;
      const { ownerScope, ...view } = await ownerHeartbeat(ctx.abortSignal);
      return view;
    }
    const client = await schedules(tasks);
    const authority = input.operation === 'heartbeat' ? { ownerScope: byPrincipal(ctx) } : {};
    const original = input.operation === 'get' ? { name: input.name }
      : await readDailyWakeUpOwnership(() => client.list({ limit: 1 }))
        ?? (input.operation === 'initialize' ? await initializeDailyWakeUp(() => client.create({
          name: 'daily-wake-up',
          expression: { type: 'cron', cron: '0 */4 * * *', timezone: config.scheduling.timezone },
          payload: { task: prompt, notification: { mode: 'dynamic' } },
        })) : null);
    if (!original) return { ...unknown, ...authority };
    const schedule = await personalTaskRead.run(true, () => client.get(original.name));
    if ('scheduleId' in original && schedule && (schedule.name !== original.name || schedule.scheduleId !== original.scheduleId))
      return { ...unknown, ...authority };
    if (!schedule && input.operation === 'get' && input.kind === undefined) {
      const authored = await authoredSchedule(input.name, ctx.abortSignal);
      if (authored) return authored;
    }
    const payload = schedule && input.operation !== 'heartbeat' ? await taskPayload(schedule.scheduleId) : null;
    const task = payload === null ? null : readTaskPayload(payload);
    const observedAt = new Date();
    const nextRun = schedule?.state === 'active' && schedule.expression.type === 'cron'
      ? new PgBoss({}).previewSchedule(schedule.expression.cron, {
        tz: schedule.expression.timezone, from: observedAt, count: 1,
      })[0]?.toISOString() ?? null : null;
    const removed = 'removedAt' in original && original.removedAt;
    return { ...authority, kind: 'task', status: schedule?.state ?? (removed ? 'removed' : 'unverified'), name: original.name,
      removedScheduleId: removed && 'scheduleId' in original ? original.scheduleId : undefined,
      schedule, task, observedAt: observedAt.toISOString(), nextRun,
      nextRunLocal: schedule?.state === 'active' && schedule.expression.type === 'single'
        ? { at: schedule.expression.at, timezone: schedule.expression.timezone ?? 'UTC' } : null };
  },
});
