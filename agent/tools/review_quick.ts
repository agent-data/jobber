import { defineTool } from 'eve/tools';
import { quickSelection } from '../lib/models';
import { assessQuick } from '../lib/quick';
import { prepareReview, reviewInput, saveAssessment } from '../lib/reviews';

export default defineTool({
  description: 'Assess one posting with the selected language model through Decisions. Supply the relevant user context. Code prepares source details. Returns relevant or not_relevant without written reasons. A failed review is unavailable and makes no judgment.',
  inputSchema: reviewInput,
  async execute(input, context) {
    const selection = quickSelection(context.session.turn.id);
    const prepared = await prepareReview(input, 'quick', { configured_at_request: selection }, context);
    const result = await assessQuick(selection, {
      user_context: input.user_context, evidence: prepared.evidence,
    }, context.abortSignal);
    const id = await saveAssessment(prepared.request_id, result, context);
    if (result.status === 'failed') {
      throw new Error(`Quick review unavailable. ${result.issue} Assessment document ${id} records the failure and basis.`);
    }
    return { assessment_document_id: id, request_document_id: prepared.request_id,
      evidence_reference: prepared.evidence.reference,
      detail_document_id: prepared.request.detail_document_id, detail_status: prepared.evidence.detail_status,
      relevance: result.answers.relevance.choice };
  },
});
