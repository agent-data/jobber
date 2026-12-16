import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { nextPage, savedPage } from '../lib/postings';

export default defineTool({
  description: 'Request the next page of a saved Find search. Retain every received record. This does not refresh the search or request later pages automatically.',
  inputSchema: z.object({ document_id: z.string().describe('The saved Find page whose next page you need.') }),
  async execute({ document_id }, context) {
    const saved = await savedPage(document_id, context);
    return nextPage(saved, context);
  },
});
