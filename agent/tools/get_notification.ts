import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { getNotification } from '../../scheduling/runtime.mjs';

export default defineTool({
  description: 'Read a retained Jobber update and its actual host evidence. Omit notification_id to check this turn’s finished update after uncertainty. Originating session IDs are provenance, not agent_get invocation IDs. Host acceptance does not prove display or human reading.',
  inputSchema: z.object({ notification_id: z.string().optional().describe('The notification ID from a Jobber update. Omit it to inspect the current turn.') }),
  async execute(input, context) {
    return getNotification({ id: input.notification_id, sessionId: context.session.id, turnId: context.session.turn.id });
  },
});
