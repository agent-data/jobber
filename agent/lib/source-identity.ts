import type { JobBasicRecord } from '@agent-data/sdk';
import type { LegacyPosting } from './saved-find';

// Keep the native identity namespace distinct from Find's observation ID.
// A source handle does not establish equivalence with an older API UUID.
export function sourceIdentity(posting: JobBasicRecord | LegacyPosting) {
  if ('handle' in posting.source) {
    const source = posting.source;
    const url = 'url' in posting ? posting.url : null;
    const tags: string[] = [];
    if (source.postingId !== null) tags.push('source-posting-handle:' + JSON.stringify([source.handle, source.postingId]));
    if (url) tags.push('source-url-handle:' + JSON.stringify([source.handle, url]));
    return { handle: source.handle, api_id: null, identifier: source.postingId, url, history_tags: tags };
  }
  const legacy = posting as LegacyPosting;
  const jobPosting = legacy.annotations.jobPosting as Record<string, unknown> | undefined;
  const identifier = jobPosting?.identifier;
  const apiId = legacy.source.api_id;
  const url = legacy.source.url;
  const tags: string[] = [];
  if (typeof identifier === 'string') tags.push('source-posting:' + JSON.stringify([apiId, identifier]));
  if (url) tags.push('source-url:' + JSON.stringify([apiId, url]));
  return { api_id: apiId, identifier: identifier ?? null, url, history_tags: tags };
}

export function sourceTag(posting: JobBasicRecord | LegacyPosting): string {
  return 'handle' in posting.source ? `source-handle:${posting.source.handle}` : `source:${posting.source.api_id}`;
}
