import { sourceEvidence } from '../lib/saved-find';
import { sourceIdentity } from '../lib/source-identity';
import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { knowledgeBank, readEvidence } from '../lib/knowledge';
import { pageView, selectedPosting, type SavedPage } from '../lib/postings';

export default defineTool({
  description: 'Read a saved page, selected posting, detail response, assessment, or scheduled result. This makes no source request. Full view returns the complete retained record. A saved observation does not establish that the job remains open.',
  inputSchema: z.object({ document_id: z.string(), posting_id: z.string().optional(),
    view: z.enum(['summary', 'full']).describe('Use summary for factual page fields. Use full to inspect complete retained evidence.') }),
  async execute(input, context) {
    if (input.posting_id) return selectedPosting({ document_id: input.document_id, posting_id: input.posting_id }, context)
      .then(({ saved, posting }) => ({ observed_at: saved.observed_at, query: saved.query, posting, source_identity: sourceIdentity(posting), ...sourceEvidence(saved.page) }));
    const value = await readEvidence(knowledgeBank(context), input.document_id, context.abortSignal);
    if (input.view === 'summary' && (value as SavedPage).kind === 'find-page') return pageView((value as SavedPage).page, input.document_id);
    return value;
  },
});
