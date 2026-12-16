import type { AgentDataError, JobFullPage, JobSearch, JobSearchCriteria } from '@agent-data/sdk';
import type { ToolContext } from 'eve/tools';
import { z } from 'zod';
import { requiredEnvironment } from './config';
import { sourceIdentity, sourceTag } from './source-identity';
import { pageView, nativeDetailRequest, savedDetailCount, sourceEvidence, type RetainedPage, type LegacyPage } from './saved-find';
export { pageView } from './saved-find';
import { ensureKnowledgeBank, knowledgeBank, readEvidence, saveEvidence } from './knowledge';

export { postingReference, detailInput } from './inputs';
import { detailInput, type PostingReference } from './inputs';
export type OperationContext = Pick<ToolContext, 'session' | 'channel' | 'conversation' | 'callId' | 'abortSignal'>;
export interface SavedPage {
  kind: 'find-page'; observed_at: string; session_id: string; call_id: string;
  query: unknown; request: unknown; response: unknown; page: RetainedPage;
  contract?: 'find.jobs.v1'; search?: JobSearch; search_document_id?: string;
}

async function client() {
  const { AgentData } = await import('@agent-data/sdk');
  return new AgentData({ apiKey: requiredEnvironment('AGENT_DATA_API_KEY'),
    ...(process.env.AGENT_DATA_BASE_URL ? { baseUrl: process.env.AGENT_DATA_BASE_URL } : {}) });
}
function responseEvidence(response: Response) {
  return { url: response.url, status: response.status, request_id: response.headers.get('x-request-id'), date: response.headers.get('date') };
}
async function retainPage(page: RetainedPage, query: unknown, request: unknown, response: unknown,
  context: OperationContext, search?: JobSearch, searchDocumentId?: string) {
  const saved: SavedPage = { kind: 'find-page', ...('searchId' in page ? { contract: 'find.jobs.v1' as const } : {}), observed_at: new Date().toISOString(),
    session_id: context.session.id, call_id: context.callId, query, request, response, page,
    ...(search ? { search } : {}), ...(searchDocumentId ? { search_document_id: searchDocumentId } : {}) };
  const tags = [`search:${'searchId' in page ? page.searchId : page.search_id}`, ...new Set(page.results.map(sourceTag)),
    ...page.results.map(row => `posting:${row.id}`), ...new Set(page.results.flatMap(row => sourceIdentity(row).history_tags))];
  const documentId = await saveEvidence(knowledgeBank(context), 'find-page', saved, context.abortSignal, tags);
  return { ...pageView(page, documentId), search_document_id: searchDocumentId, search };
}

function operationFailure(error: unknown, recovery: { search_id?: string; search_document_id?: string; idempotency_key?: string; phase?: string; cursor?: string }): never {
  if (!(error instanceof Error)) throw error;
  const details: Partial<AgentDataError> = error;
  // Keep only diagnostic scalars: SDK errors own authenticated Requests, and Eve
  // recursively inspects Error.cause. See ../../docs/find-error-boundary.md.
  throw new Error(JSON.stringify({ name: error.name, message: error.message, code: details.code, status: details.status, kind: details.kind, request_id: details.requestId,
    ...recovery, phase: details.phase ?? recovery.phase, search_id: details.searchId ?? recovery.search_id, cursor: details.cursor ?? recovery.cursor }));
}

export async function listJobSources(signal: AbortSignal) {
  const api = await client();
  try {
    return await api.find.jobs.listSources({ signal, responseStyle: 'data' });
  } catch (error) {
    operationFailure(error, {});
  }
}

export async function cancelJobSearch(searchId: string, signal: AbortSignal) {
  const api = await client();
  try {
    return await api.find.jobs.cancelSearch(searchId, { signal, responseStyle: 'data' });
  } catch (error) {
    operationFailure(error, { search_id: searchId });
  }
}

async function collectPage(context: OperationContext, request: JobSearchCriteria | { searchId: string }, idempotencyKey?: string) {
  const api = await client();
  const jobs = api.find.jobs;
  const bank = knowledgeBank(context);
  await ensureKnowledgeBank(bank, context.abortSignal);
  let search: JobSearch | undefined;
  let searchDocumentId: string | undefined;
  let pageCursor: string | undefined;
  let phase: string | undefined;
  let pageResponse: ReturnType<typeof responseEvidence> | undefined;
  const onSearch = async (state: JobSearch) => {
    search = state;
    // Retain the accepted/recovered identity once, before SDK-managed waiting.
    if (!searchDocumentId) {
      const record = {
        session_id: context.session.id, kind: 'job-search', call_id: context.callId,
        observed_at: new Date().toISOString(), request, search: state, idempotency_key: idempotencyKey,
      };
      searchDocumentId = await saveEvidence(bank, 'job-search', record, context.abortSignal, [`search:${state.id}`]);
    }
  };
  try {
    let page: JobFullPage;
    if ('searchId' in request) {
      search = await jobs.waitForSearch(request.searchId, { signal: context.abortSignal, onSearch });
      pageCursor = search.result.firstPageCursor;
      phase = 'page';
      const result = await jobs.getPage(pageCursor, { view: 'full', signal: context.abortSignal });
      page = result.data;
      pageResponse = responseEvidence(result.response);
    } else {
      page = await jobs.search(request, { view: 'full', signal: context.abortSignal, idempotencyKey, onSearch,
        onResponse: exchange => { if (exchange.phase === 'page') pageResponse = responseEvidence(exchange.response); } });
    }
    pageCursor = page.pagination.currentCursor;
    phase = 'evidence';
    return await retainPage(page, search?.request ?? request, request, pageResponse, context, search, searchDocumentId);
  } catch (error) {
    operationFailure(error, { search_id: search?.id ?? ('searchId' in request ? request.searchId : undefined),
      search_document_id: searchDocumentId, idempotency_key: idempotencyKey, phase, cursor: pageCursor });
  }
}
export async function findPage(criteria: JobSearchCriteria, context: OperationContext, idempotencyKey?: string) {
  return collectPage(context, criteria, idempotencyKey);
}
export async function resumeSearch(searchId: string, context: OperationContext) {
  return collectPage(context, { searchId });
}
export async function nextPage(saved: SavedPage, context: OperationContext) {
  const page = saved.page;
  const searchId = 'searchId' in page ? page.searchId : page.search_id;
  const cursor = 'searchId' in page ? page.pagination.nextCursor : page.pagination.next_cursor;
  if (cursor == null) {
    if (!('searchId' in page) && page.pagination.has_more) {
      throw new Error('The retained page reports more results but contains no next cursor. Read its saved evidence.');
    }
    return { search_id: searchId, has_more: false, note: 'This saved search has no next page.' };
  }
  try {
    const api = await client();
    if ('searchId' in page) {
      const result = await api.find.jobs.getPage(cursor, { view: 'full', signal: context.abortSignal });
      return await retainPage(result.data, saved.query, { cursor }, responseEvidence(result.response), context, saved.search, saved.search_document_id);
    }
    // SDK 0.3.0 preserves generic cursor-only reads. The historical cursor selects
    // the retained jobs format even though new generic jobs submission is removed.
    const result = await api.find({ cursor, view: 'full' }, { signal: context.abortSignal });
    return await retainPage(result.data as LegacyPage, saved.query, { cursor }, responseEvidence(result.response), context);
  } catch (error) { operationFailure(error, { search_id: searchId, search_document_id: saved.search_document_id, phase: 'page', cursor }); }
}
export async function savedPage(documentId: string, context: OperationContext): Promise<SavedPage> {
  const saved = await readEvidence(knowledgeBank(context), documentId, context.abortSignal) as SavedPage;
  if (saved.kind !== 'find-page') throw new Error(`${documentId} is not a saved Find page.`);
  return saved;
}
export async function selectedPosting(reference: PostingReference, context: OperationContext) {
  const saved = await savedPage(reference.document_id, context);
  const posting = saved.page.results.find(row => row.id === reference.posting_id);
  if (!posting) throw new Error(`Posting ${reference.posting_id} does not occur in document ${reference.document_id}.`);
  return { saved, posting };
}
export async function prepareDetails(input: z.infer<typeof detailInput>, context: OperationContext) {
  const { saved, posting } = await selectedPosting(input, context);
  const reference = { document_id: input.document_id, posting_id: input.posting_id };
  const basis = { reference, observed_at: saved.observed_at, posting, ...sourceEvidence(saved.page) };
  if (input.detail_document_id && !input.refresh) {
    const observation = await readEvidence(knowledgeBank(context), input.detail_document_id, context.abortSignal) as {
      kind: string; reference: PostingReference; detail: { status: string }; observed_at: string;
    };
    if (observation.kind !== 'posting-detail' || observation.reference.document_id !== input.document_id || observation.reference.posting_id !== input.posting_id) {
      throw new Error('The supplied detail document does not belong to this saved posting.');
    }
    return { ...basis, detail_status: observation.detail.status, detail_document_id: input.detail_document_id, detail: observation.detail };
  }
  if (savedDetailCount(posting) && !input.refresh) return { ...basis, detail_status: 'saved-details' as const };
  const detailRequest = nativeDetailRequest(posting);
  if (!detailRequest) return { ...basis, detail_status: 'source-summary-only' as const };
  const api = await client();
  const { AgentDataError } = await import('@agent-data/sdk');
  let detail: unknown;
  try {
    const source = await api.apis.open(detailRequest.apiHandle, { signal: context.abortSignal });
    const result = await source.request(detailRequest.operation, detailRequest.inputs, { signal: context.abortSignal });
    detail = { status: 'retrieved', data: result.data, response: responseEvidence(result.response) };
  } catch (error) {
    if (!(error instanceof AgentDataError)) throw error;
    if (context.abortSignal.aborted) operationFailure(error, {
      search_id: 'searchId' in saved.page ? saved.page.searchId : saved.page.search_id,
      search_document_id: saved.search_document_id, phase: 'detail',
    });
    detail = { status: 'failed', error: { name: error.name, message: error.message, kind: error.kind,
      code: error.code, status: error.status, request_id: error.requestId, body: error.body, body_text: error.bodyText } };
  }
  const observation = { kind: 'posting-detail', reference, request: detailRequest, observed_at: new Date().toISOString(),
    session_id: context.session.id, call_id: context.callId, detail };
  const documentId = await saveEvidence(knowledgeBank(context), 'posting-detail', observation, context.abortSignal,
    [`posting:${input.posting_id}`, `evidence:${input.document_id}`, sourceTag(posting), ...sourceIdentity(posting).history_tags]);
  return { ...basis, detail_status: (detail as { status: string }).status, detail_document_id: documentId, detail };
}
