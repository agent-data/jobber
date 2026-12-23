import { defineHook } from 'eve/hooks';
import { schedules } from 'eve/schedules';
import { notificationChoices } from '../lib/notification-routing';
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
    ctx.emitData('choices', JSON.parse(JSON.stringify(await notificationChoices(ctx))));
  },
} });
