import type { ModelSelection } from '../../models/settings.mjs';
import { config } from './config';
import { savedDetailCount } from './saved-find';
import { prepareDetails, selectedPosting, type OperationContext } from './postings';
import { knowledgeBank, readEvidence, saveEvidence } from './knowledge';
import { sourceIdentity, sourceTag } from './source-identity';

export { reviewInput, deepAssessment } from './inputs';
export type { ReviewInput } from './inputs';
import type { DirectAssessmentInput, PostingReference, ReviewInput } from './inputs';

export async function prepareReview(input: ReviewInput, mode: 'quick' | 'deep', model: { configured_at_request: ModelSelection }, context: OperationContext) {
  const evidence = await prepareDetails(input, context);
  const request = { kind: 'review-request', mode,
    ...model, user_context: input.user_context,
    evidence_reference: evidence.reference, source_identity: sourceIdentity(evidence.posting),
    detail_document_id: 'detail_document_id' in evidence ? evidence.detail_document_id : null,
    detail_status: evidence.detail_status, started_at: new Date().toISOString(),
    session_id: context.session.id, call_id: context.callId };
  const requestId = await saveEvidence(knowledgeBank(context), 'review-request', request, context.abortSignal,
    [`posting:${input.posting_id}`, `evidence:${input.document_id}`, `review:${mode}`, sourceTag(evidence.posting), ...request.source_identity.history_tags]);
  return { request, request_id: requestId, evidence };
}

export async function saveAssessment(requestId: string, result: unknown, context: OperationContext) {
  const request = await readEvidence(knowledgeBank(context), requestId, context.abortSignal) as Awaited<ReturnType<typeof prepareReview>>['request'];
  if (request.kind !== 'review-request') throw new Error('The assessment basis must be a saved review request.');
  const record = { kind: 'assessment', request_document_id: requestId,
    completed_at: new Date().toISOString(), session_id: context.session.id, call_id: context.callId, result };
  return saveEvidence(knowledgeBank(context), 'assessment', record, context.abortSignal, [`request:${requestId}`,
    `posting:${request.evidence_reference.posting_id}`, `evidence:${request.evidence_reference.document_id}`,
    ...(request.source_identity?.history_tags ?? [])]);
}

export async function prepareDirectAssessment(input: DirectAssessmentInput, context: OperationContext) {
  const { saved, posting } = await selectedPosting(input, context);
  const reference = { document_id: input.document_id, posting_id: input.posting_id };
  let detailStatus = savedDetailCount(posting) ? 'saved-details' : 'page-only';
  if (input.detail_document_id) {
    const observation = await readEvidence(knowledgeBank(context), input.detail_document_id, context.abortSignal) as {
      kind: string; reference: PostingReference; detail: { status: string };
    };
    if (observation.kind !== 'posting-detail' || observation.reference.document_id !== input.document_id || observation.reference.posting_id !== input.posting_id) {
      throw new Error('The supplied detail document does not belong to this saved posting.');
    }
    detailStatus = observation.detail.status;
  }
  const record = {
    kind: 'assessment', mode: 'direct', assessment: input.assessment, user_context: input.user_context,
    evidence_reference: reference, evidence_observed_at: saved.observed_at,
    detail_document_id: input.detail_document_id ?? null, detail_status: detailStatus,
    recorded_at: new Date().toISOString(), recorded_by: 'jobber', owner: config.memory.scope,
    session_id: context.session.id, turn_id: context.session.turn.id, call_id: context.callId,
    source: posting.source, source_identity: sourceIdentity(posting),
  };
  const tags = [`posting:${input.posting_id}`, `evidence:${input.document_id}`,
    sourceTag(posting), 'assessment:direct', ...record.source_identity.history_tags];
  return { record, tags };
}
