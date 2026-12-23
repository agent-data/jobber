import { hash } from 'node:crypto';
import { defineState } from 'eve/context';
import { isChannel } from 'eve/channels';
import type { HookContext } from 'eve/hooks';
import schedulesChannel from '../channels/schedules';
import { conversationOrigin, type ConversationContext, notificationSetting, taskOrigin } from './task-notification';
import { listNotificationDestinations } from '../../scheduling/runtime.mjs';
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
  session: { schedule?: HookContext['session']['schedule']; turn?: HookContext['session']['turn'] };
}
export function scheduledNotificationSetting(context: RoutingContext) {
  const schedule = context?.session?.schedule;
  if (!schedule) return { kind: 'unscheduled' as const };
  if (context.channel && isChannel(context.channel, schedulesChannel)) {
    const metadata = context.channel.metadata;
    const setting = notificationSetting.safeParse(metadata?.notification);
    const provenance = metadata?.provenance;
    const origin = taskOrigin.optional().safeParse(metadata?.origin);
    const matches = provenance?.source === 'dynamic'
      ? schedule.definition === 'tasks' && !!schedule.instance && !!schedule.occurrenceId &&
        provenance.definition === schedule.definition && provenance.instance === schedule.instance && provenance.occurrenceId === schedule.occurrenceId
      : provenance?.source === 'fixed' && !!schedule.definition && schedule.definition !== 'tasks' && schedule.instance === undefined && schedule.occurrenceId === undefined;
    if (setting.success && matches && origin.success)
      return { kind: 'scheduled' as const, notification: setting.data, origin: origin.data };
  } else if (context.channel && schedule.definition && schedule.definition !== 'tasks') {
    // Native Eve schedules can carry their own setting or no Jobber policy.
    const policy = context.channel.metadata?.notification;
    if (policy === undefined) return { kind: 'native' as const };
    const setting = notificationSetting.safeParse(policy);
    if (setting.success) return { kind: 'scheduled' as const, notification: setting.data };
  }
  return { kind: 'blocked' as const, blocker: { code: 'missing_task_notification',
    message: 'This scheduled session has no matching task notification setting. Inspect the task and its scheduled channel context before creating a new update.' } };
}

// Only instructions for the deciding generation can establish this revision.
// A concurrent list call may finish before the model has seen its output.
// See ../../scheduling/NOTIFICATION-POLICY.md.
const observed = defineState<{ turnId: string; revision: string | null } | null>('jobber.notification-guidance', () => null);
const revision = (text: string) => hash('sha256', text, 'hex');

export function observeGuidance(turnId: string, revision: string | null) {
  observed.update(() => ({ turnId, revision }));
}

export async function currentGuidance() {
  try {
    const snapshot = await readNotificationPreferences(config.workspace);
    return snapshot.available
      ? { guidance: `Current editable notification guidance from ${snapshot.path}:\n\n${snapshot.content}`, revision: revision(snapshot.content) }
      : { guidance: `${missingPreferences(snapshot.path).message} Earlier preference text in conversation history is not current guidance.`, revision: null };
  } catch (error) {
    return { guidance: 'Current notification preferences could not be read: ' + (error instanceof Error ? error.message : String(error)), revision: null };
  }
}

export async function notificationChoices(context: ConversationContext) {
  const task = scheduledNotificationSetting(context);
  const current = conversationOrigin(context);
  const origin = task.kind === 'scheduled' ? task.origin : undefined;
  const destinations = (await listNotificationDestinations()).map(row => ({
    ...row,
    ...(row.destination_ref === current?.destination_ref && { current_conversation: true }),
    ...(row.destination_ref === origin?.destination_ref && { task_origin: true }),
  }));
  if (task.kind === 'scheduled' && task.notification.mode === 'specific')
    return { destinations, notification: task.notification };
  return { destinations, guidance: (await currentGuidance()).guidance };
}

// Preserve a known request even if resolution later fails. Do no I/O and
// reject nothing before the original is committed. See NOTIFICATION-POLICY.md.
export function requestedNotificationRef(context: RoutingContext, proposedRef?: string) {
  const task = scheduledNotificationSetting(context);
  return task.kind === 'scheduled' && task.notification.mode === 'specific'
    ? task.notification.destination_ref : proposedRef;
}

// Called inside persistNotification.prepareRouting, after custody commits. Same-turn
// retries never reach here, so later edits cannot silently reroute an original.
export async function prepareNotificationRouting(context: RoutingContext, proposedRef?: string) {
  const task = scheduledNotificationSetting(context);
  if (task.kind === 'blocked') return { blocker: task.blocker };
  if (task.kind === 'unscheduled') return { destinationRef: proposedRef };
  if (task.kind === 'native') return proposedRef ? { destinationRef: proposedRef } : {
    blocker: { code: 'destination_selection_required', message: 'Original retained but unsent. Choose an established destination for a new scheduled update.' },
  };
  if (task.notification.mode === 'specific') return { destinationRef: task.notification.destination_ref };
  const preferences = await readNotificationPreferences(config.workspace);
  if (!preferences.available) return { blocker: missingPreferences(preferences.path) };
  if (!proposedRef) return { blocker: { code: 'destination_selection_required',
    message: 'Original retained but unsent. This task requires dynamic selection. Use current notification preferences and list_notification_destinations to choose an established destination for a new update.' } };
  const decision = observed.get();
  if (!decision || decision.turnId !== context.session.turn?.id || decision.revision !== revision(preferences.content))
    return { blocker: { code: 'preferences_changed',
      message: 'Original retained but unsent. The guidance for this choice changed or could not be verified. Check current preferences and choose again for a new update.' } };
  return { destinationRef: proposedRef };
}
