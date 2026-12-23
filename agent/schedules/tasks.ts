import { defineDynamicSchedules } from 'eve/schedules';
import { taskInput, prepareTaskNotification, readTaskPayload } from '../lib/task-notification';
import channel from '../channels/schedules';
import { currentScheduleCreator } from '../lib/local-auth';
import { taskScope } from '../lib/heartbeat';
import { provider } from '../../scheduling/runtime.mjs';

// Registration alone creates no schedule or session. Current compiled agent/memory
// configuration is used at delivery; retain intent, not a model/context snapshot.
export default defineDynamicSchedules({
  id: 'tasks',
  description: 'Manage shared tasks, including the heartbeat. Use the full returned name. For timing alone omit payload. Before replacing instructions or delivery, read both with daily_wake_up get and preserve the unchanged field. Verify changes after approval and completion.',
  inputSchema: taskInput,
  scope: taskScope,
  async preparePayload(payload) {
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
