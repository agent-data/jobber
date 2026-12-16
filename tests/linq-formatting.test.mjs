import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Render authored text locally without contacting the provider.
// Import the adapter actually bundled by Eve, not a second top-level adapter.
const eveRoot = process.env.JOBBER_EVE_RENDERER_ROOT ?? fileURLToPath(new URL('../node_modules/eve/', import.meta.url));
const { createLinqAdapter } = await import(pathToFileURL(resolve(eveRoot, 'dist/src/compiled/@linqapp/chat-sdk-adapter/index.js')));
const adapter = createLinqAdapter({ apiKey: 'unused-local-rendering', signingSecret: 'unused-local-rendering' });

test('native Linq rendering separates paragraphs and list items without moving emphasis', () => {
  const markdown = '**Search status**\n\nI am checking the roles.\n\n- Browser automation\n- **Login reliability**\n\nI will summarize the relevant evidence.';
  const rendered = adapter.converter.renderDecoratedPostable({ markdown });
  assert.deepEqual(rendered, {
    value: 'Search status\n\nI am checking the roles.\n\nBrowser automation\nLogin reliability\n\nI will summarize the relevant evidence.',
    decorations: [
      { style: 'bold', range: [0, 13] },
      { style: 'bold', range: [60, 77] },
    ],
  });
});
