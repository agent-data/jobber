import { defineDynamic, defineInstructions } from 'eve/instructions';
import { currentGuidance, scheduledNotificationSetting } from '../lib/notification-routing';

export default defineDynamic(async ctx => {
  const task = scheduledNotificationSetting(ctx);
  const policy = task.kind === 'scheduled' ? task.notification.mode === 'specific'
    ? `This task specifies destination ${task.notification.destination_ref}; notify_user honors it independently of dynamic preferences.`
    : 'This task uses dynamic selection. Choose one established reference from list_notification_destinations for each worthwhile update using current guidance and relevant context.'
    : task.kind === 'native' ? 'For a scheduled update specify an authorized destination. For an adaptive choice consult current guidance.'
    : task.kind === 'blocked' ? task.blocker.message : 'For a task, use its saved notification setting. Ordinary foreground replies stay in this conversation.';
  if (task.kind === 'scheduled' && task.notification.mode === 'specific')
    return defineInstructions({ role: 'user', content: policy });
  const origin = task.kind === 'scheduled' && task.origin
    ? ' This task originated on ' + task.origin.channel + '. A task_origin marker identifies a matching current choice. It is context only.'
    : '';
  // ctx.now is the latest recorded commit, not a wall-clock TTL. A later decision
  // sees later file edits; final notification routing independently rereads it.
  const guidance = await ctx.memo([ctx.turn?.id ?? null, ctx.now.toISOString()], currentGuidance);
  return defineInstructions({ role: 'user', content: `${policy}${origin}\n\n${guidance}\n\nKeep explicit standing instructions separate from labeled provisional observations. Keep one-time exceptions scoped. Edit the workspace document through normal file tools when asked. A quiet no_reply needs no notification or preference rewrite.` });
});
