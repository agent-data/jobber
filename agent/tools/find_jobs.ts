import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { findPage } from '../lib/postings';

export default defineTool({
  description: 'Start one job search, wait for completion, and retain its first full page. Use keyword searches and supported structured criteria. Follow research-opportunities for search guidance and examples. Return compact facts and evidence references. Use find_next_page for another saved page. Use read_saved_evidence for received records. Find retrieves postings. Jobber assesses personal fit. Stopping this tool stops waiting, not the accepted search. Use resume_job_search with its search ID.',
  inputSchema: z.object({
    keywords: z.string().describe('Job titles, responsibilities, or technical keywords, as in a job-board search. Keep personal background and conditional preferences in the context used to assess postings.'),
    location: z.string().describe('A city, region, or country. Include region and country context when useful. No fixed format or default country applies.'),
    workplaceTypes: z.array(z.string()).optional().describe('OR alternatives, such as remote, hybrid, or onsite. Find accepts source-specific labels. Omit or use [] for unrestricted workplace types.'),
    employmentTypes: z.array(z.string()).optional().describe('OR alternatives, such as full_time, part_time, contract, or internship. Find accepts source-specific labels. Omit or use [] for unrestricted employment types.'),
    posted: z.object({
      start: z.string().optional().describe('Inclusive publication boundary as a timezone-qualified RFC3339 timestamp. Omission leaves this boundary open.'),
      end: z.string().optional().describe('Exclusive publication boundary as a timezone-qualified RFC3339 timestamp. Omission leaves this boundary open.'),
    }).nullable().optional().describe('Omit for the last seven days. Use null or {} for unrestricted dates. Custom ranges receive no default boundaries.'),
    sources: z.array(z.string()).min(1).optional().describe('Source handles from list_job_sources. Omit to search all enabled sources. An explicit empty array is invalid.'),
    sort: z.enum(['newest', 'oldest']).optional().describe('Order saved records by observed posting date. Omit to preserve retained order. This does not rank personal fit.'),
    idempotency_key: z.string().optional().describe('Reuse a previously supplied key with identical criteria after an uncertain submission. A new search needs a new key.'),
  }),
  async execute({ idempotency_key, ...criteria }, context) {
    return findPage(criteria, context, idempotency_key);
  },
});
