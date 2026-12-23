import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { notificationChoices } from '../lib/notification-routing';

export default defineTool({
  description: 'Inspect authorized destinations and current guidance. For “here” require current_conversation. For adaptive selection consider all choices, including task_origin when present. Direct sends finished text. An action asks the receiving assistant to work and can use models or tools. Use it only when requested. A subscription follows the receiving client’s rules. Clarify ambiguity. Reachability and delivery remain unknown. This tool does not send.',
  inputSchema: z.object({}),
  async execute(_input, context) { return notificationChoices(context); },
});
