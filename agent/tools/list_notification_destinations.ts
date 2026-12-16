import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { listNotificationDestinations } from '../../scheduling/runtime.mjs';

export default defineTool({
  description: 'Inspect established authorized notification destinations, conversation references and observed provenance. Routes alone are not recipients. Reachability and delivery are unknown until observed. Select one destination_ref when notifying; this tool does not send.',
  inputSchema: z.object({}),
  async execute() { return { destinations: await listNotificationDestinations() }; },
});
