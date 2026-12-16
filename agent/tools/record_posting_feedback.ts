import { config } from '../lib/config';
import { defineTool } from 'eve/tools';
import { z } from 'zod';
import { postingReference } from '../lib/inputs';
import { knowledgeBank, readEvidence, saveEvidence } from '../lib/knowledge';
import { selectedPosting } from '../lib/postings';
import { sourceIdentity, sourceTag } from '../lib/source-identity';

export default defineTool({
  description: 'Record the user’s words about one saved posting, including decisions, conditions, and instructions. Keep your interpretation separate. This adds a record without changing prior feedback or assessments. Record broader preferences through native memory. Use revises_document_id when the user changes earlier feedback.',
  inputSchema: postingReference.extend({
    user_statement: z.string().describe('Quote the user’s words about this posting. Preserve conditions and explicit instructions.'),
    agent_interpretation: z.string().optional().describe('Your interpretation of the statement, if needed. Do not present it as the user’s words.'),
    revises_document_id: z.string().optional().describe('An earlier feedback document that this statement revises. The earlier record remains available.'),
  }),
  async execute(input, context) {
    const { posting } = await selectedPosting(input, context);
    const bank = knowledgeBank(context);
    if (input.revises_document_id) {
      const previous = await readEvidence(bank, input.revises_document_id, context.abortSignal) as { kind: string };
      if (previous.kind !== 'user-feedback') throw new Error('The revised document must contain user feedback.');
    }
    const reference = { document_id: input.document_id, posting_id: input.posting_id };
    const record = {
      kind: 'user-feedback', reference, user_statement: input.user_statement,
      ...(input.agent_interpretation === undefined ? {} : { agent_interpretation: input.agent_interpretation }),
      ...(input.revises_document_id === undefined ? {} : { revises_document_id: input.revises_document_id }),
      recorded_at: new Date().toISOString(), recorded_by: 'jobber', owner: config.memory.scope,
      session_id: context.session.id, turn_id: context.session.turn.id, call_id: context.callId,
      source: posting.source, source_identity: sourceIdentity(posting),
    };
    const documentId = await saveEvidence(bank, 'user-feedback', record, context.abortSignal,
      [`posting:${input.posting_id}`, `evidence:${input.document_id}`, sourceTag(posting), ...record.source_identity.history_tags,
        ...(input.revises_document_id ? [`revises:${input.revises_document_id}`] : [])]);
    return { document_id: documentId, ...record };
  },
});
