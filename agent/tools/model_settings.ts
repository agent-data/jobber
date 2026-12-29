import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { providerNames } from '../../models/native.mjs';
import { listModels } from '../../models/discovery.mjs';
import { modelSettingsReport, readModelSettings, reasoningLevels, updateModelSettings } from '../../models/settings.mjs';

// Ordinary Eve tools run on the runtime step host, with shared settings access.
// https://eve.dev/docs/tools#define-a-tool
export default defineTool({
  description: 'Show saved settings, list current models on request or save the exact choice the user requested. Listing refreshes the provider catalog and can renew a login. Keep sign-in in the owner’s private terminal. Read current settings before changing one field. Deep review can follow main or use an explicit selection. Your current turn keeps its model. Report the returned saved status, shared scope, and application timing.',
  inputSchema: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('show') }),
    z.object({ operation: z.literal('list'), provider: z.enum(providerNames),
      search: z.string().optional().describe('Filter by part of a model ID or name.') }),
    z.object({ operation: z.literal('follow_main') }).describe('Make deep review follow the main model and reasoning settings.'),
    z.object({
      operation: z.literal('set'), role: z.enum(['main', 'deep']),
      selection: z.object({
        provider: z.string(), model: z.string(), reasoning: z.enum(reasoningLevels),
        speed: z.enum(['standard', 'fast']).optional().describe('Gateway speed request only. Fast can cost more. On other connections use the exact model ID, including any speed suffix.'),
        modelContextWindowTokens: z.number().int().positive().optional()
          .describe('Optional context window from authoritative provider or server information. Omit to use Eve catalog metadata.'),
      }),
    }),
  ]),
  execute(input, ctx) {
    if (input.operation === 'list') return listModels(input.provider, input.search, ctx?.abortSignal);
    if (input.operation === 'show') return modelSettingsReport(readModelSettings());
    if (input.operation === 'follow_main') return updateModelSettings('deep', { followMain: true });
    return updateModelSettings(input.role, input.selection);
  },
});
