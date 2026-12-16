import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { resumeSearch } from '../lib/postings';

export default defineTool({
  description: 'Resume waiting for an existing search and retain its first saved page. This does not submit another search. Find the search ID in job-search evidence or a prior error. Stopping this tool stops waiting, not the search. A failed or cancelled search returns an error. Expired pages remain unavailable.',
  inputSchema: z.object({ search_id: z.string().describe('The accepted search ID. Do not use a posting ID or document ID.') }),
  async execute({ search_id }, context) { return resumeSearch(search_id, context); },
});
