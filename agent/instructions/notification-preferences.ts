import { defineDynamic, defineInstructions } from 'eve/instructions';
import { config } from '../lib/config';
import { readNotificationPreferences, missingPreferences } from '../../notifications/preferences.mjs';
import { scheduledNotificationSetting } from '../lib/notification-routing';

export default defineDynamic(async ctx => {
  const task = scheduledNotificationSetting(ctx);
  const policy = task.kind === 'scheduled' ? task.notification.mode === 'specific'
    ? `This task specifies destination ${task.notification.destination_ref}; notify_user honors it independently of dynamic preferences.`
    : 'This task uses dynamic selection. Choose one established reference from list_notification_destinations for each worthwhile update using current guidance and relevant context.'
    : task.kind === 'blocked' ? task.blocker.message : 'For a task, use its saved notification setting. Ordinary foreground replies stay in this conversation.';
  if (task.kind === 'scheduled' && task.notification.mode === 'specific')
    return defineInstructions({ role: 'user', content: policy });
  // ctx.now is the latest recorded commit, not a wall-clock TTL. A later decision
  // sees later file edits; final notification routing independently rereads it.
  const snapshot = await ctx.memo([ctx.turn?.id ?? null, ctx.now.toISOString()], async () => {
    try { return await readNotificationPreferences(config.workspace); }
    catch (error) { return { path: '', content: '', available: false, error: error instanceof Error ? error.message : String(error) }; }
  });
  const guidance = 'error' in snapshot ? `Current notification preferences could not be read: ${snapshot.error}`
    : snapshot.available ? `Current editable notification guidance from ${snapshot.path}:\n\n${snapshot.content}`
    : `${missingPreferences(snapshot.path).message} Earlier preference text in conversation history is not current guidance.`;
  return defineInstructions({ role: 'user', content: `${policy}\n\n${guidance}\n\nKeep explicit standing instructions separate from labeled provisional observations. Keep one-time exceptions scoped. Edit the workspace document through normal file tools when asked. A quiet no_reply needs no notification or preference rewrite.` });
});
