import { createHash, randomUUID } from 'node:crypto';
import type { MemoryScopeContext } from 'eve/memory';
import { config } from './config';

// Native Hindsight documents are the evidence store. No local copy is canonical.
export class HindsightHttpError extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    super(`Hindsight returned HTTP ${status}: ${body}`);
    this.status = status;
    this.body = body;
  }
}

export function knowledgeBank(context?: MemoryScopeContext): string {
  const owner = config.memory.scope;
  const identity = JSON.stringify([config.memory.namespace, 'posting-evidence', owner]);
  return `jobber-evidence-${createHash('sha256').update(identity).digest('hex')}`;
}

async function request(path: string, signal: AbortSignal, body?: unknown): Promise<Response> {
  const headers = new Headers({ Accept: 'application/json' });
  const key = process.env.HINDSIGHT_API_KEY;
  if (key) headers.set('Authorization', `Bearer ${key}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${config.hindsight.url.replace(/\/$/, '')}/v1/default/knowledge-banks${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers, signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new HindsightHttpError(response.status, await response.text());
  return response;
}

export async function ensureKnowledgeBank(bank: string, signal: AbortSignal): Promise<void> {
  // Hindsight's create operation returns an existing knowledge bank unchanged.
  await request('', signal, { bank_id: bank });
}

export async function saveEvidence(bank: string, kind: string, value: { session_id: string }, signal: AbortSignal, tags: string[] = []): Promise<string> {
  const id = `${kind}-${randomUUID()}`;
  const text = JSON.stringify(value);
  const receipt = await (await request(`/${encodeURIComponent(bank)}/ingest`, signal, {
    items: [{ document_id: id, filename: `${id}.json`, text, tags: [kind, `session:${value.session_id}`, ...tags] }], async: false,
  })).json() as { document_ids: string[]; operation_ids: string[] };
  if (!receipt.document_ids.includes(id)) throw new Error(`Hindsight did not acknowledge evidence document ${id}.`);
  return id;
}

export async function readEvidence(bank: string, id: string, signal: AbortSignal): Promise<unknown> {
  return (await request(`/${encodeURIComponent(bank)}/documents/${encodeURIComponent(id)}/file`, signal)).json();
}

export interface EvidenceDocument {
  document_id: string;
  filename: string | null;
  size_bytes: number;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  error: string | null;
  tags: string[];
  created_at: string | null;
  updated_at: string | null;
  document_url: string;
}

export async function listEvidence(bank: string, input: { limit: number; offset: number; tags?: string[] }, signal: AbortSignal) {
  const query = new URLSearchParams({ limit: String(input.limit), offset: String(input.offset) });
  for (const tag of input.tags ?? []) query.append('tags', tag);
  const page = await (await request(`/${encodeURIComponent(bank)}/documents?${query}`, signal)).json() as {
    documents: EvidenceDocument[]; total: number;
  };
  const next = input.offset + page.documents.length;
  return { ...page, offset: input.offset, next_offset: next < page.total ? next : null };
}
