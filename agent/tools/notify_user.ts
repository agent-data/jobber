import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { persistNotification } from '../../scheduling/runtime.mjs';

import { prepareNotificationRouting } from '../lib/notification-routing';

export default defineTool({
  description: 'Retain this turn’s finished Jobber update before resolving its destination. Blocked means retained but unsent. Complete evidence saves and any needed schedule changes first. Success ends the turn. Persistence does not prove host delivery. After an uncertain result, use get_notification before repeating this action. Use no_reply when no update is useful.',
  availableInSubagents: false,
  endsTurn: true,
  inputSchema: z.object({
    destination_ref: z.string().optional().describe('An established reference from list_notification_destinations. Omit only for a task-selected or explicitly configured destination.'),
    message: z.string().describe('The complete compact update. Preserve the original wording for delivery and replay.'),
    findings: z.array(z.string()).describe('Exact saved evidence document IDs used by this update. Use an empty array when none applies.'),
  }),
  async execute(input, context) {
    return persistNotification({ message: input.message, findings: input.findings, destinationRef: input.destination_ref, prepareRouting: () => prepareNotificationRouting(context, input.destination_ref), origin: {
      session_id: context.session.id, turn_id: context.session.turn.id, call_id: context.callId,
      ...(context.session.schedule ? { schedule: context.session.schedule } : {}),
    } });
  },
});
