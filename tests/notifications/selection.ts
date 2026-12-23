import { defineHook } from 'eve/hooks';
import { schedules } from 'eve/schedules';
import { currentGuidance, notificationChoices, observeGuidance, prepareNotificationRouting, scheduledNotificationSetting } from '../lib/notification-routing';
import tasks from '../schedules/tasks';

// Copied into the isolated check only. The native client sees the actual
// active conversation. A tools-only invocation would have a virtual session.
export default defineHook({ events: {
  async 'turn.started'(_event, ctx) {
    ctx.cancel('Observe selection before inference.');
    if (!ctx.session.schedule && ctx.channel.kind === 'channel:eve') {
      const client = await schedules(tasks);
      const expression = { type: 'cron', cron: '0 12 * * 1', timezone: 'UTC' } as const;
      const task = 'Reassess my saved search.';
      try {
        const here = await client.create({ name: 'here', expression, payload: { task, notification: { mode: 'here' } } });
        ctx.emitData('created-here', here.name);
        const adaptive = await client.create({ name: 'adaptive', expression, payload: { task, notification: { mode: 'dynamic' } } });
        ctx.emitData('created-adaptive', adaptive.name);
      } catch (error) { ctx.emitData('creation-error', String(error)); }
    }
    const choices = await notificationChoices(ctx);
    ctx.emitData('choices', JSON.parse(JSON.stringify(choices)));
    const task = scheduledNotificationSetting(ctx);
    if (task.kind !== 'scheduled' || task.notification.mode !== 'dynamic') return;
    const proposed = choices.destinations.find(row => !row.task_origin)?.destination_ref;
    const unobserved = await prepareNotificationRouting(ctx, proposed);
    // Replay the actual setup revision first, then the owner's current
    // preferences. A sibling list must not replace the deciding revision.
    observeGuidance(ctx.session.turn.id, process.env.PROBE_INITIAL_REVISION!);
    await notificationChoices(ctx);
    const changed = await prepareNotificationRouting(ctx, proposed);
    observeGuidance(ctx.session.turn.id, (await currentGuidance()).revision);
    const current = await prepareNotificationRouting(ctx, proposed);
    ctx.emitData('guidance-match', JSON.parse(JSON.stringify({ unobserved, changed, current })));
  },
} });
