import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { knowledgeBank, listEvidence } from '../lib/knowledge';

export default defineTool({
  description: 'List saved searches, details, assessments, user feedback, and scheduled results across sessions. This makes no source or model request. Follow document IDs with read_saved_evidence. Find pages contain every received posting, including unreviewed postings. Prior assessments describe their supplied context, not permanent user decisions. Identity tags occur only on newer records. Use find-page to include all page formats. Older records use source:API_ID. New records use source-handle:HANDLE.',
  inputSchema: z.object({
    limit: z.number().int().min(1).describe('Requested document count. Hindsight trims values above 500 to 500.'),
    offset: z.number().int().min(0).describe('Use zero for the first page. Use next_offset for another saved page.'),
    tags: z.array(z.string()).optional().describe('Match any supplied exact tag. Use find-page, job-search, user-feedback, source-handle:HANDLE, posting:POSTING_ID, or request:REVIEW_DOCUMENT_ID. Use source:API_ID for older source records. Use scheduled-search-result or schedule:NAME for scheduled outcomes. Use session:SESSION_ID for documents that the session created. Returned tags also identify source postings.'),
  }),
  async execute(input, context) {
    return listEvidence(knowledgeBank(context), input, context.abortSignal);
  },
});
