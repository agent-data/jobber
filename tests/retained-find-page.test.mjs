import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPostings } from './postings.mjs';
import test from 'node:test';

const capture = process.env.JOBBER_RETAINED_FIND_PAGE;

test('Find preserves all received posting annotations in the agent result', {
  skip: capture ? false : 'Set JOBBER_RETAINED_FIND_PAGE to a retained Find page document.',
}, async () => {
  const { pageView } = await loadPostings();
  const saved = JSON.parse(readFileSync(capture, 'utf8'));
  assert.equal(saved.kind, 'find-page');
  assert.ok(saved.page.results.length > 0, 'The retained page must contain real postings.');
  const view = pageView(saved.page, 'retained-page-regression');
  assert.equal(view.postings.length, saved.page.results.length);
  for (const received of saved.page.results) {
    const returned = view.postings.find(posting => posting.reference.posting_id === received.id);
    assert.ok(returned, `Missing received posting: ${received.id}`);
    for (const [field, value] of Object.entries(received.annotations)) {
      assert.deepEqual(returned[field], value, `Lost annotation ${field} for ${received.id}`);
    }
  }
});
