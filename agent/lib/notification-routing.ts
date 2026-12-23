import { isChannel } from 'eve/channels';
import type { HookContext } from 'eve/hooks';
import schedulesChannel from '../channels/schedules';
import { notificationSetting } from './task-notification';
import { config } from './config';
import { readNotificationPreferences, missingPreferences } from '../../notifications/preferences.mjs';

// A handler schedule can post an ordinary channel reply. Only Jobber’s private
// channel and Eve’s channel-less schedules have no reply to post. See notifications/README.md.
export function isUnattendedSchedule(origin: { channel?: string; schedule?: object }) {
  if (!origin.schedule || !origin.channel) return false;
  return origin.channel === 'schedule' || isChannel({ kind: origin.channel }, schedulesChannel);
}

interface RoutingContext {
  channel: HookContext['channel'];
  session: { schedule?: HookContext['session']['schedule'] };
}
export function scheduledNotificationSetting(context: RoutingContext) {
  const schedule = context.session.schedule;
  if (!schedule) return { kind: 'unscheduled' as const };
  if (isChannel(context.channel, schedulesChannel)) {
    const metadata = context.channel.metadata;
    const setting = notificationSetting.safeParse(metadata.notification);
    const provenance = metadata.provenance;
    const matches = provenance?.source === 'dynamic'
      ? provenance.definition === schedule.definition && provenance.instance === schedule.instance && provenance.occurrenceId === schedule.occurrenceId
      : provenance?.source === 'fixed' && schedule.instance === undefined && schedule.occurrenceId === undefined;
    if (setting.success && matches)
      return { kind: 'scheduled' as const, notification: setting.data };
  }
  return { kind: 'blocked' as const, blocker: { code: 'missing_task_notification',
    message: 'This scheduled session has no matching task notification setting. Inspect the task and its scheduled channel context before creating a new update.' } };
}

// Called inside persistNotification.prepareRouting, after custody commits. Same-turn
// retries never reach here, so later edits cannot silently reroute an original.
export async function prepareNotificationRouting(context: RoutingContext, proposedRef?: string) {
  const task = scheduledNotificationSetting(context);
  if (task.kind === 'blocked') return { blocker: task.blocker };
  if (task.kind === 'unscheduled') return { destinationRef: proposedRef };
  if (task.notification.mode === 'specific') return { destinationRef: task.notification.destination_ref };
  const preferences = await readNotificationPreferences(config.workspace);
  if (!preferences.available) return { blocker: missingPreferences(preferences.path) };
  if (!proposedRef) return { blocker: { code: 'destination_selection_required',
    message: 'Original retained but unsent. This task requires dynamic selection. Use current notification preferences and list_notification_destinations to choose an established destination for a new update.' } };
  return { destinationRef: proposedRef };
}
