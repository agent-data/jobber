import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { modelSettingsReport, readModelSettings, reasoningLevels, updateModelSettings } from '../../models/settings.mjs';

// Ordinary Eve tools run on the runtime step host, with shared settings access.
// https://eve.dev/docs/tools#define-a-tool
export default defineTool({
  description: 'Read shared model settings or save the model change the user requested. Use exact model IDs. Read current settings before changing one field. Deep review can follow main or use an explicit selection. Your current turn keeps its model. Report the returned saved status, shared scope, and application timing.',
  inputSchema: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('show') }),
    z.object({ operation: z.literal('follow_main') }).describe('Make deep review follow the main model and reasoning settings.'),
    z.object({
      operation: z.literal('set'), role: z.enum(['main', 'deep']),
      selection: z.object({
        provider: z.string(), model: z.string(), reasoning: z.enum(reasoningLevels),
        modelContextWindowTokens: z.number().int().positive().optional()
          .describe('Optional context window from authoritative provider or server information. Omit to use Eve catalog metadata.'),
      }),
    }),
  ]),
  execute(input) {
    if (input.operation === 'show') return modelSettingsReport(readModelSettings());
    if (input.operation === 'follow_main') return updateModelSettings('deep', { followMain: true });
    return updateModelSettings(input.role, input.selection);
  },
});
