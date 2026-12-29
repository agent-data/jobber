import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverModels, languageModels } from '../models/discovery.mjs';

// Separate opt-in public reads. Names, limits and prices come from live rows.
// No owner key or private account should be available in this test shell.
for (const provider of ['gateway', 'openrouter']) {
  test(provider + ' publishes searchable text choices and separates tool support from memory output', async () => {
    const inventory = await discoverModels(provider, { scope: 'public' });
    const chat = languageModels(inventory);
    const image = 'google/gemini-2.5-flash-image';
    const lite = chat.find(row => row.id === 'google/gemini-2.5-flash-lite');
    assert.ok(lite?.name.includes('Flash Lite'));
    assert.equal(lite.tools, true);
    assert.equal(lite.structured, true);
    assert.match(lite.details, /\$0\.1 .*\$0\.4/);
    assert.ok(inventory.models.some(row => row.id === image));
    assert.equal(chat.some(row => row.id === image), false);
    if (provider === 'openrouter')
      assert.ok(languageModels(inventory, 'memory').some(row => row.id === image));
  });
}
