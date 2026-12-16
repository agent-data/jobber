// Focused public tool checks against existing native Hindsight documents.
// Run explicitly with the real capture and its stable owner namespace.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const localTypeScript = specifier.startsWith('.') && !extname(specifier) && context.parentURL?.includes('/agent/');
    return nextResolve(localTypeScript ? `${specifier}.ts` : specifier, context);
  },
});
const { default: list } = await import('../agent/tools/list_saved_evidence.ts');
const { default: read } = await import('../agent/tools/read_saved_evidence.ts');
const capturePath = process.env.JOBBER_HISTORY_CAPTURE;
const documentId = process.env.JOBBER_HISTORY_DOCUMENT_ID;
assert.ok(capturePath, 'Set JOBBER_HISTORY_CAPTURE to an actual retained Find-page file.');
assert.ok(documentId, 'Set JOBBER_HISTORY_DOCUMENT_ID to its native Hindsight document ID.');
const capture = JSON.parse(readFileSync(capturePath, 'utf8'));
const context = {
  session: { id: capture.session_id, auth: { current: { principalType: 'local-dev', principalId: 'local-dev' } } },
  abortSignal: new AbortController().signal,
};

test('saved history lists existing observations without fetching a source', async () => {
  const result = await list.execute(list.inputSchema.parse({ limit: 1, offset: 0, tags: [`search:${capture.page.search_id}`] }), context);
  assert.equal(result.total, 1);
  assert.equal(result.documents[0].document_id, documentId);
  assert.equal(result.documents[0].status, 'ready');
  assert.equal(result.next_offset, null);
  const after = await list.execute(list.inputSchema.parse({ limit: 1, offset: 1, tags: [`search:${capture.page.search_id}`] }), context);
  assert.equal(after.total, 1);
  assert.deepEqual(after.documents, []);
});

test('exact reads preserve every received posting and the original source evidence', async () => {
  const result = await read.execute({ document_id: documentId, view: 'full' }, context);
  assert.deepEqual(result, capture);
});

test('the saved page exposes source identity independently from the Find observation ID', async () => {
  const result = await read.execute({ document_id: documentId, view: 'summary' }, context);
  const first = result.postings[0];
  assert.equal(first.source_identity.api_id, capture.page.results[0].source.api_id);
  assert.equal(first.source_identity.identifier, capture.page.results[0].annotations.jobPosting.identifier);
  assert.equal(first.source_identity.url, capture.page.results[0].source.url);
  assert.ok(first.source_identity.history_tags.some(tag => tag.startsWith('source-posting:')));
  assert.equal(first.reference.posting_id, capture.page.results[0].id);
});

test('prior quick and deep assessments retain their own supplied preference context', async () => {
  const requests = await list.execute({ limit: 500, offset: 0, tags: ['review-request'] }, context);
  const modes = new Set();
  for (const item of requests.documents) {
    const basis = await read.execute({ document_id: item.document_id, view: 'full' }, context);
    if (basis.evidence_reference.document_id !== documentId) continue;
    modes.add(basis.mode);
    assert.ok(basis.user_context.length > 0);
    assert.ok(capture.page.results.some(posting => posting.id === basis.evidence_reference.posting_id));
    const assessments = await list.execute({ limit: 500, offset: 0, tags: [`request:${item.document_id}`] }, context);
    assert.ok(assessments.documents.length > 0);
    for (const assessment of assessments.documents) {
      const value = await read.execute({ document_id: assessment.document_id, view: 'full' }, context);
      assert.equal(value.request_document_id, item.document_id);
      assert.equal(value.kind, 'assessment');
      assert.equal(value.result.status, 'completed');
      if (basis.mode === 'quick') {
        assert.equal(value.result.answers.relevance.choice, 'not_relevant');
        assert.equal('reasons' in value.result, false);
      } else {
        assert.ok(Array.isArray(value.result.data.reasons));
      }
    }
  }
  assert.deepEqual([...modes].sort(), ['deep', 'quick']);
});

test('history preserves native ANY matching for multiple document tags', async () => {
  const input = list.inputSchema.parse({ limit: 500, offset: 0, tags: ['find-page', 'assessment'] });
  const result = await list.execute(input, context);
  assert.equal(result.total, 3);
  assert.ok(result.documents.every(document => document.tags.some(tag => ['find-page', 'assessment'].includes(tag))));
});
