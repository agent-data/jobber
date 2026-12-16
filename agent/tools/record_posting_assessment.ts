import { defineTool } from 'eve/tools';
import { directAssessmentInput } from '../lib/inputs';
import { knowledgeBank, saveEvidence } from '../lib/knowledge';
import { prepareDirectAssessment } from '../lib/reviews';

export default defineTool({
  description: 'Save your own assessment of one posting with the relevant user context and saved evidence references. This preserves earlier assessments. It verifies the references without fetching source details or calling a reviewer. Read the saved assessment through read_saved_evidence. Use record_posting_feedback for the user’s decisions.',
  inputSchema: directAssessmentInput,
  async execute(input, context) {
    const { record, tags } = await prepareDirectAssessment(input, context);
    const documentId = await saveEvidence(knowledgeBank(context), 'assessment', record, context.abortSignal, tags);
    return { document_id: documentId, evidence_reference: record.evidence_reference,
      detail_document_id: record.detail_document_id, detail_status: record.detail_status, recorded_at: record.recorded_at };
  },
});
