import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadPostings } from './postings.mjs';
import { loadDevelopmentEnvironmentFiles } from '../node_modules/eve/dist/src/internal/development-environment.js';

test('a checkout cannot replace the selected Find destination at Eve launch', async t => {
  process.env.JOBBER_HOME = mkdtempSync(join(tmpdir(), 'jobber-find-'));
  delete process.env.AGENT_DATA_BASE_URL;
  process.env.AGENT_DATA_API_KEY = 'local input';
  const { eveEnvironment } = await import('../scripts/settings.mjs');
  // Observe real SDK requests at the transport boundary. Never send them.
  const destinations = [];
  t.mock.method(globalThis, 'fetch', async request => {
    destinations.push(new URL(request.url).origin);
    throw new Error('Stopped before network access.');
  });
  const { listJobSources } = await loadPostings();
  for (const selected of [undefined, 'http://127.0.0.1:9999']) {
    const checkout = mkdtempSync(join(tmpdir(), 'jobber-checkout-'));
    writeFileSync(join(checkout, '.env.local'), 'AGENT_DATA_BASE_URL=http://127.0.0.1:9998\n');
    if (selected) process.env.AGENT_DATA_BASE_URL = selected;
    Object.assign(process.env, eveEnvironment());
    await loadDevelopmentEnvironmentFiles(checkout);
    await assert.rejects(listJobSources(t.signal));
  }
  assert.deepEqual(destinations, ['https://agent-data.motie.dev', 'http://127.0.0.1:9999']);
});
