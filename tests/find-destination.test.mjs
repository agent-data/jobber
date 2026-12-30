import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('a checkout cannot replace the selected Find destination at Eve launch', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'jobber-checkout-'));
  writeFileSync(join(checkout, '.env.local'), 'AGENT_DATA_BASE_URL=http://127.0.0.1:9998\n');
  // Settings captures which key and address came from the shell at import.
  // Launch each selection in its own process, as the installed command does.
  const home = mkdtempSync(join(tmpdir(), 'jobber-find-'));
  for (const selected of [undefined, 'http://127.0.0.1:9999']) {
    const env = { HOME: home, JOBBER_HOME: home, AGENT_DATA_API_KEY: 'local input' };
    if (selected) env.AGENT_DATA_BASE_URL = selected;
    const origin = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { mock } from 'node:test';
      import { defaults, eveEnvironment } from './scripts/settings.mjs';
      import { loadPostings } from './tests/postings.mjs';
      import { loadDevelopmentEnvironmentFiles } from './node_modules/eve/dist/src/internal/development-environment.js';
      Object.assign(process.env, eveEnvironment(defaults().hindsight));
      await loadDevelopmentEnvironmentFiles(process.argv[1]);
      // Observe the actual SDK destination without sending the request.
      mock.method(globalThis, 'fetch', async request => {
        process.stdout.write(new URL(request.url).origin);
        throw new Error('Stopped before network access.');
      });
      const { listJobSources } = await loadPostings();
      await assert.rejects(listJobSources(new AbortController().signal));
    `, checkout], { env, encoding: 'utf8' });
    assert.equal(origin, selected ?? 'https://agent-data.motie.dev');
  }
});
