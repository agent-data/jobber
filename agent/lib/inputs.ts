import { z } from 'zod';

export const postingReference = z.object({
  document_id: z.string().describe('The saved page document from find_jobs, find_next_page, or resume_job_search.'),
  posting_id: z.string().describe('The exact posting ID within that saved page.'),
});
export const detailInput = postingReference.extend({
  detail_document_id: z.string().optional().describe('Reuse a saved detail observation for this posting. Omit it to use details within the saved page.'),
  refresh: z.boolean().optional().describe('Request new source details even when the saved posting already contains details.'),
});
export type PostingReference = z.infer<typeof postingReference>;
export const reviewInput = detailInput.extend({
  user_context: z.string().describe('Relevant background, preferences, conditions, trade-offs, corrections, and posting-specific feedback. Supply natural language, not a keyword list.'),
});
export type ReviewInput = z.infer<typeof reviewInput>;
export const deepAssessment = z.object({
  relevance: z.enum(['relevant', 'not_relevant', 'uncertain']),
  reasons: z.array(z.string()),
  conflicts: z.array(z.string()),
  unresolved_questions: z.array(z.string()),
  evidence: z.array(z.string()).describe('Identify the supplied posting or detail evidence that supports the assessment.'),
});

export const directAssessmentInput = postingReference.extend({
  detail_document_id: z.string().optional().describe('The saved detail document used for this assessment. Omit it when you used only the saved page.'),
  user_context: reviewInput.shape.user_context,
  assessment: z.string().describe('Your qualitative assessment, including its reasons, conflicts, and unresolved questions. Keep user decisions separate.'),
});
export type DirectAssessmentInput = z.infer<typeof directAssessmentInput>;
