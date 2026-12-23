import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { persistNotification } from '../../scheduling/runtime.mjs';

import { isUnattendedSchedule, prepareNotificationRouting, requestedNotificationRef } from '../lib/notification-routing';

export default defineTool({
  description: 'Save one combined proactive update before routing. Verify evidence and schedule changes first. On unattended Jobber or channel-less schedules a save ends the turn, even if blocked. In live conversations and on channels that post scheduled replies, reply with the outcome. Blocked means saved but unsent. A queue or publication does not prove arrival. Check get_notification after uncertainty.',
  availableInSubagents: false,
  inputSchema: z.object({
    destination_ref: z.string().optional().describe('An established reference from list_notification_destinations. Omit only for a task-selected or explicitly configured destination.'),
    message: z.string().describe('The complete compact update. Preserve the original wording for delivery and replay.'),
    findings: z.array(z.string()).describe('Exact saved evidence document IDs used by this update. Use an empty array when none applies.'),
  }),
  async execute(input, context) {
    return persistNotification({
      message: input.message, findings: input.findings,
      destinationRef: requestedNotificationRef(context, input.destination_ref),
      prepareRouting: () => prepareNotificationRouting(context, input.destination_ref),
      origin: {
        session_id: context.session.id, turn_id: context.session.turn.id, call_id: context.callId,
        channel: context.channel.kind,
        ...(context.session.schedule ? { schedule: context.session.schedule } : {}),
      },
    });
  },
  // Eve passes the successful result alone. Keep the serving channel with the original.
  // https://eve.dev/docs/tools#end-the-turn-after-a-tool-call
  endsTurn: result => result.custody === 'persisted' && isUnattendedSchedule(result.origin),
});
