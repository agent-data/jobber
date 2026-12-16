import type { JobBasicRecord, JobFullRecord, JobPage, OperationSelector, GroupedInputs } from '@agent-data/sdk';
import { sourceIdentity } from './source-identity';

// Historical reader shapes are independent from the current SDK's callable Find API.
// See docs/find-jobs.md for the two retained contracts and their identity namespaces.
export interface LegacyPosting {
  id: string;
  source: { api_id: string; name: string; url: string | null; retrieved_at: string };
  annotations: Record<string, unknown>;
  matches_filters: boolean | null;
  unknown_filters?: string[];
  details: unknown[];
  detail_request?: { api_handle: string; operation: OperationSelector; inputs: GroupedInputs } | null;
}
export interface LegacyPage {
  search_id: string;
  results: LegacyPosting[];
  pagination: { has_more: boolean; next_cursor?: string | null };
  location?: unknown;
  source_errors?: unknown;
  note?: unknown;
}
export type SavedPosting = JobBasicRecord | JobFullRecord | LegacyPosting;
export type RetainedPage = JobPage | LegacyPage;

export function nativeDetailRequest(posting: SavedPosting) {
  if ('detailRequest' in posting) return posting.detailRequest;
  const request = posting.detail_request;
  return request ? { apiHandle: request.api_handle, operation: request.operation, inputs: request.inputs } : null;
}
export function savedDetailCount(posting: SavedPosting): number {
  return 'details' in posting ? posting.details.length : 0;
}
export function postingView(posting: SavedPosting, documentId: string) {
  const facts = 'annotations' in posting ? posting.annotations : (() => {
    const { id, source, detailRequest, ...fields } = posting;
    if ('details' in fields) {
      const { description, jobPosting, details, ...basic } = fields;
      return basic;
    }
    return fields;
  })();
  return { reference: { document_id: documentId, posting_id: posting.id }, source: posting.source,
    ...facts, source_identity: sourceIdentity(posting),
    ...('annotations' in posting ? { matches_filters: posting.matches_filters, unknown_filters: posting.unknown_filters } : {}),
    saved_detail_count: savedDetailCount(posting), detail_request_available: nativeDetailRequest(posting) !== null };
}
export function sourceEvidence(page: RetainedPage) {
  return 'searchId' in page
    ? { partial: page.partial, ...('sourceOutcomes' in page ? { source_outcomes: page.sourceOutcomes } : {}) }
    : { source_errors: page.source_errors };
}
export function pageView(page: RetainedPage, documentId: string) {
  return { document_id: documentId,
    ...('searchId' in page ? {
      search_id: page.searchId, view: page.view, collected_count: page.collectedCount,
      has_more: page.pagination.nextCursor !== null, ...sourceEvidence(page),
    } : {
      search_id: page.search_id, location: page.location, source_errors: page.source_errors,
      note: page.note, has_more: page.pagination.has_more,
    }),
    postings: page.results.map(posting => postingView(posting, documentId)),
  };
}
