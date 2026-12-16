import { defineWorkflowTool, type WorkflowStepToolContext } from 'eve/tools';
import { reviewInput, deepAssessment, type ReviewInput } from '../lib/inputs';

export default defineWorkflowTool({
  description: 'Obtain an independent written assessment of one posting through the native specialist. Supply relevant user context. Code prepares source details and retains the assessment basis. Return relevance, reasons, conflicts, and unresolved questions. This does not require a quick review first.',
  inputSchema: reviewInput,
  async execute(input, context) {
    'use workflow';
    const prepared = await prepare(input, context);
    const response = await context.agent('posting_reviewer').send(JSON.stringify({
      user_context: input.user_context, evidence: prepared.evidence,
    }), { outputSchema: deepAssessment, signal: context.abortSignal });
    const result = await response.result();
    const id = await retain(prepared.request_id, result, context);
    if (result.status === 'completed' && result.data === undefined) {
      throw new Error(`Deep review returned no structured assessment. Read retained document ${id} for the native result.`);
    }
    return { assessment_document_id: id, request_document_id: prepared.request_id,
      evidence_reference: prepared.evidence.reference, detail_status: prepared.evidence.detail_status,
      detail_document_id: prepared.request.detail_document_id, status: result.status,
      ...(result.status === 'completed' ? { assessment: result.data } : {}),
      ...(result.status === 'failed' ? { error: { message: result.error.message } } : {}) };
  },
});

async function prepare(input: ReviewInput, context: WorkflowStepToolContext) {
  'use step';
  const { prepareReview } = await import('../lib/reviews');
  const { readRoleSelection } = await import('../../models/settings.mjs');
  // This observation precedes the independent child's turn. Actual call choice
  // is native child.opened → child model.started, linked by session/call below.
  return prepareReview(input, 'deep', { configured_at_request: readRoleSelection('deep') }, context);
}
prepare.maxRetries = 0;

async function retain(requestId: string, result: unknown, context: WorkflowStepToolContext) {
  'use step';
  const { saveAssessment } = await import('../lib/reviews');
  return saveAssessment(requestId, result, context);
}
retain.maxRetries = 0;
