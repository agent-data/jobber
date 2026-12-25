import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { text } from 'node:stream/consumers';
import test from 'node:test';

// Read an actual managed-start log. Avoid exposing log text or URLs even on failure.
export async function checkHindsightLog(logPath, offset, port, { verifyCpu = false } = {}) {
  assert.ok(logPath, 'Select a real managed-start log with JOBBER_HINDSIGHT_LOG.');
  assert.ok(Number.isSafeInteger(offset) && offset >= 0, 'The log offset must be a nonnegative byte offset.');
  const log = await text(createReadStream(logPath, { start: offset }));
  for (const [uri] of log.matchAll(/postgres(?:ql)?:\/\/[^\s]+/g)) {
    const url = URL.parse(uri);
    assert.ok(url && url.username === '***' && url.password === '***', 'PostgreSQL credentials must be masked.');
  }

  // Jobber starts PostgreSQL. Hindsight logs its connection to that server.
  // See ../docs/storage.md and https://hindsight.ai/oss/developer/installation#run-with-external-postgresql
  const connection = log.match(/INFO.*hindsight_api\.config - Database: (postgres(?:ql)?:\/\/\S+)/);
  const url = connection && URL.parse(connection[1]);
  assert.ok(url && url.hostname === '127.0.0.1' && url.port && url.pathname === '/hindsight',
    'Hindsight must identify its managed database and loopback port.');
  if (port !== undefined)
    assert.equal(url.port, String(port), 'Hindsight must use the PostgreSQL port reported by Jobber.');
  // Hindsight 1.3.1 logs each model's resolved device after loading its
  // weights. Required MLX packages on Apple silicon do not establish use.
  // See ../docs/install-checks.md#check-startup-through-the-installed-command.
  if (verifyCpu) {
    const lines = log.split('\n');
    for (const provider of ['Embeddings', 'Reranker']) {
      const message = provider + ': local provider initialized';
      assert.ok(lines.some(line => line.includes(message) && line.includes('device: cpu')),
        provider + ' must initialize on CPU in this launch.');
    }
  }
  assert.ok(log.includes('Application startup complete.'), 'Hindsight must report completed startup.');
}

if (process.argv[1] === import.meta.filename) {
  test('managed Hindsight preserves startup diagnostics without PostgreSQL credentials', () =>
    checkHindsightLog(process.env.JOBBER_HINDSIGHT_LOG, Number(process.env.JOBBER_HINDSIGHT_LOG_OFFSET ?? 0)));
}
