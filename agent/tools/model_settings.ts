import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { providerNames } from '../../models/native.mjs';
import { listModels, listingRoles } from '../../models/discovery.mjs';
import { modelSettingsReport, readModelSettings, reasoningLevels, updateModelSettings } from '../../models/settings.mjs';

// Eve 1.27 measures the JSON value in UTF-8. See docs/model-controls.md
// for the pinned budget and the full-detail search path.
const fits = (value: unknown) => Buffer.byteLength(JSON.stringify(value)) <= 48_000;

// Ordinary Eve tools run on the runtime step host, with shared settings access.
// https://eve.dev/docs/tools#define-a-tool
export default defineTool({
  description: 'Show saved settings, list current models on request or save the exact choice the user requested. Listing can renew a login. Services without a list can show dated public names. Keep sign-in in the owner’s private terminal. Read current settings before changing one field. Deep review can follow main or use an explicit selection. Your current turn keeps its model. Report the returned saved status, shared scope, and application timing.',
  inputSchema: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('show') }),
    z.object({ operation: z.literal('list'), provider: z.enum(providerNames),
      role: z.enum(listingRoles).optional().describe('Defaults to main including any linked quick review. Use deep for an independent deep choice or all for the full unfiltered catalog.'),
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
    if (input.operation === 'list') return listModels(input.provider, input.search, ctx?.abortSignal, input.role);
    if (input.operation === 'show') return modelSettingsReport(readModelSettings());
    if (input.operation === 'follow_main') return updateModelSettings('deep', { followMain: true });
    return updateModelSettings(input.role, input.selection);
  },
  toModelOutput(output) {
    if (!('models' in output) || fits(output)) return { type: 'json', value: output };
    const { models, ...catalog } = output;
    const summary = { ...catalog, count: models.length,
      next: 'List again with search for part of a name or ID. Search the exact ID to see details.' };
    const choices = { ...summary, models: models.map(({ id, name }) => ({ id, name })) };
    if (fits(choices)) return { type: 'json', value: choices };
    const ids = { ...summary, ids: models.map(row => row.id) };
    return { type: 'json', value: fits(ids) ? ids : summary };
  },
});
