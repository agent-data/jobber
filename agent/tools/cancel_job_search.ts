import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { cancelJobSearch } from '../lib/postings';

export default defineTool({
  description: 'Request cancellation of an accepted search when the user wants its remote work to stop. Cancellation is best effort. Return the current search state. Completion can win the race. Cancelling a search does not undo completed source calls.',
  inputSchema: z.object({ search_id: z.string().describe('The accepted search ID. Do not use a posting ID or document ID.') }),
  async execute({ search_id }, context) {
    return cancelJobSearch(search_id, context.abortSignal);
  },
});
