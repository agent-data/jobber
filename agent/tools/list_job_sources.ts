import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { listJobSources } from '../lib/postings';

export default defineTool({
  description: 'List enabled job sources with their handles, known coverage, and native pagination support. This does not start a search. Use these handles for an explicit source selection.',
  inputSchema: z.object({}),
  async execute(_input, context) {
    return listJobSources(context.abortSignal);
  },
});
