import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSettings } from '../models/settings.mjs';
import { connectionChanges } from '../scripts/connections.mjs';
import { previewSettings } from '../scripts/settings.mjs';

test('only active service inputs affect a build, including explicit terminal withdrawal', () => {
  const draft = (...channel) => previewSettings(connectionChanges({}, { channel })).values;
  const terminal = draft('terminal');
  const additions = draft('terminal', 'mcp', 'mcp:work', 'a2a', 'linq', 'telegram');
  assert.deepEqual(buildSettings(additions), buildSettings(terminal));
  assert.deepEqual(buildSettings(draft('mcp')).connections, []);
  assert.notDeepEqual(buildSettings(draft('mcp')), buildSettings(terminal));
  assert.equal(additions.connections.length, 6);
});
