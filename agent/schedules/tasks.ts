import { defineDynamicSchedules } from 'eve/schedules';
import { taskInput, prepareTaskNotification, readTaskPayload } from '../lib/task-notification';
import channel from '../channels/schedules';
import { currentScheduleCreator } from '../lib/local-auth';
import { delegatedOwner, ownerHeartbeat, scheduleChange, taskScope } from '../lib/heartbeat';
import { provider } from '../../scheduling/runtime.mjs';

// Registration alone creates no schedule or session. Current compiled agent/memory
// configuration is used at delivery; retain intent, not a model/context snapshot.
export default defineDynamicSchedules({
  id: 'tasks',
  description: 'Schedule an authorized task for a later unattended Jobber session.',
  inputSchema: taskInput,
  scope: taskScope,
  approval: { disable: scheduleChange, enable: scheduleChange, update: scheduleChange, delete: scheduleChange },
  async preparePayload(payload, ctx) {
    if (ctx.operation === 'update' && delegatedOwner(ctx)) {
      // scope sees the operation and name, but not the patch. Timing-only
      // updates skip payload preparation and preserve the original creator.
      const { name } = await ownerHeartbeat(ctx.abortSignal);
      if (name === ctx.name) throw new Error('Change heartbeat timing with the expression only. Its task and notification setting must stay intact.');
    }
    await prepareTaskNotification(payload.notification);
    return payload;
  },
  provider,
  auth: ({ principal }) => currentScheduleCreator(principal),
  async run({ payload, occurrence, to }) {
    const task = readTaskPayload(payload);
    const delivery = await to(channel, { inbox: occurrence.scheduleId, notification: task.notification,
      provenance: { source: 'dynamic', definition: 'tasks', instance: occurrence.name, occurrenceId: occurrence.executionId },
    }).send(task.task, {
      idempotencyKey: `${occurrence.executionId}:run`, title: occurrence.displayName ?? occurrence.name,
    });
    console.info(JSON.stringify({ event: 'schedule.session.admitted', scheduleId: occurrence.scheduleId,
      occurrenceId: occurrence.executionId, sessionId: delivery.sessionId, deliveryId: delivery.deliveryId }));
  },
});
