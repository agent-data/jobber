import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverModels, languageModels, modelListing } from '../models/discovery.mjs';

import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PassThrough, Writable } from 'node:stream';
import http from 'node:http';
import { memorySetup } from '../scripts/managed-memory.mjs';
import { findGatewayDefault, modelLists, pickModelChoice, modelPicker } from '../scripts/model-picker.mjs';

function picker(entries) {
  const input = new PassThrough();
  let position = 0;
  const output = new Writable({ write(chunk, _, done) {
    if (chunk.toString().includes(entries[position]?.[0])) {
      const [, keys] = entries[position++];
      setImmediate(() => input.write(keys));
    }
    done();
  } });
  return { input, output, signal: AbortSignal.timeout(15000) };
}

test('a newly listed Gateway model retains verified capacity in setup and models pick', async t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-catalog-'));
  const prior = process.env.JOBBER_HOME;
  process.env.JOBBER_HOME = home;
  t.after(() => { if (prior === undefined) delete process.env.JOBBER_HOME; else process.env.JOBBER_HOME = prior; });
  const config = (...args) => JSON.parse(execFileSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' }, encoding: 'utf8',
  }));
  const selected = await pickModelChoice(undefined, { ...picker([
    ['Model provider', 'gateway\x1b[B \r'], ['Chat model', 'vercel/auto\x1b[B \r'],
  ]), beforeList: () => assert.fail('Gateway public browsing must not request credentials') });
  assert.equal(selected.choice.model, 'vercel/auto');
  const baseline = config('setup', '--json', '--provider', 'gateway', '--model', selected.choice.model);
  if (baseline.modelReadiness.main.status === 'resolved') {
    assert.equal(selected.choice.modelContextWindowTokens, undefined);
    return;
  }
  assert.equal(selected.choice.modelContextWindowTokens, selected.metadata.contextWindow);
  execFileSync(process.execPath, ['scripts/jobber.mjs', 'setup', '--provider', 'google', '--model', 'gemini-2.5-flash-lite'],
    { env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' } });
  const result = await modelPicker(picker([
    ['Model role', '\r'], ['Model provider', 'gateway\x1b[B \r'],
    ['Chat model', 'vercel/auto\x1b[B \r'], ['Reasoning (Eve setting)', '\r'],
  ]));
  assert.equal(result.status, 'saved');
  assert.deepEqual(result.saved.main, selected.choice);
  const report = config('config').modelReadiness.main;
  if (report.status !== 'pending-build') {
    assert.equal(report.status, 'resolved');
    assert.equal(report.contextWindowTokens, selected.metadata.contextWindow);
  }
});

test('memory reuses the matching live list but not a changed credential or a failed refresh',
  { skip: !http.setGlobalProxyFromEnv }, async () => {
    const { memoryInventory } = await import('../scripts/model-picker.mjs');
    const lists = modelLists();
    const target = { provider: 'gateway', credential: 'AI_GATEWAY_API_KEY', scope: 'public' };
    const memory = { route: target.provider, credential: target.credential, cachedOnly: true };
    const read = () => discoverModels('gateway', { scope: 'public' });
    const { inventory } = await lists.refresh(target, read);
    assert.ok(inventory?.models.length);
    assert.equal((await memoryInventory(lists, memory)).inventory, inventory);
    assert.equal((await memoryInventory(lists, { ...memory, credential: 'HINDSIGHT_API_LLM_API_KEY' })).inventory, undefined);
    const restore = http.setGlobalProxyFromEnv({ HTTPS_PROXY: 'http://127.0.0.1:1' });
    try {
      const failed = await lists.refresh(target, read);
      assert.equal(failed.error.temporary, true);
      assert.equal(failed.inventory, inventory); // Explicit stale browsing only.
      assert.equal((await memoryInventory(lists, memory)).inventory, undefined);
      assert.equal(lists.matching(target.provider, target.credential), undefined);
    } finally { restore(); }
    lists.invalidate(target.credential);
    assert.equal(lists.get(target), undefined);
  });

test('an explicit Gateway default retry can recover after a refused connection',
  { skip: !http.setGlobalProxyFromEnv || !process.env.JOBBER_HINDSIGHT_PYTHON }, async () => {
    const memory = memorySetup({ provider: 'gateway', mode: 'managed', python: process.env.JOBBER_HINDSIGHT_PYTHON });
    const lists = modelLists();
    const target = { provider: 'gateway', credential: memory.credential, scope: 'public' };
    // https://nodejs.org/api/http.html#httpsetglobalproxyfromenvproxyenv
    const restore = http.setGlobalProxyFromEnv({ HTTPS_PROXY: 'http://127.0.0.1:1' });
    try {
      const reports = [];
      assert.equal(await findGatewayDefault(lists, memory, message => reports.push(message)), undefined);
      assert.equal(reports.length, 1);
      assert.equal(lists.get(target).error.temporary, true);
    } finally { restore(); }
    // The installed OpenAI-compatible client can reduce the retain budget.
    // Use a configured value above GPT-5 nano's listed output ceiling.
    const key = 'HINDSIGHT_API_RETAIN_MAX_COMPLETION_TOKENS';
    const prior = process.env[key];
    try {
      process.env[key] = '150000';
      const configured = memorySetup({ provider: 'gateway', mode: 'managed', python: process.env.JOBBER_HINDSIGHT_PYTHON });
      assert.equal(configured.maxCompletion, 150000);
      const chosen = await findGatewayDefault(lists, configured);
      const row = lists.get(target).inventory.models.find(row => row.id === chosen);
      assert.equal(chosen, 'openai/' + configured.defaultModel);
      assert.ok(row.maxOutput < configured.maxCompletion);
    } finally {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    }
  });

for (const provider of ['requesty', 'requesty-eu']) {
  test(provider + ' preserves published text, tool, schema and size limits', async () => {
    const inventory = await discoverModels(provider, { scope: 'public' });
    const independent = languageModels(inventory, 'deep')
      .find(row => row.tools && row.structured === false && row.contextWindow > 0 && row.maxOutput > 0);
    assert.ok(independent?.contextWindow > 0 && independent.maxOutput > 0);
    assert.ok(!languageModels(inventory, 'main').includes(independent));
    assert.ok(inventory.models.some(row => row.tools === false));
    assert.ok(inventory.models.some(row => row.text === false));
  });
}

// Separate opt-in public reads. Names, limits and prices come from live rows.
// No owner key or private account should be available in this test shell.
for (const provider of ['gateway', 'openrouter']) {
  test(provider + ' publishes searchable text choices and separates tool support from memory output', async () => {
    const lists = modelLists();
    const credential = provider === 'gateway' ? 'AI_GATEWAY_API_KEY' : 'HINDSIGHT_API_LLM_API_KEY';
    const target = { provider, credential, scope: 'public' };
    const { inventory } = await lists.refresh(target, () => discoverModels(provider, { scope: 'public' }));
    assert.equal(lists.get(target).inventory, inventory);
    lists.invalidate(credential);
    assert.equal(lists.get(target), undefined);
    const { default: tool } = await import('../agent/tools/model_settings.ts');
    const listing = modelListing(inventory, undefined, 'chat');
    const { type, value } = tool.toModelOutput(listing);
    assert.equal(type, 'json');
    assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 48_000);
    assert.equal(value.access, listing.access);
    if (value.count !== undefined) {
      assert.equal(value.count, listing.models.length);
      assert.match(value.next, /search/);
      if (value.models) assert.deepEqual(value.models, listing.models.map(({ id, name }) => ({ id, name })));
      if (value.ids) assert.deepEqual(value.ids, listing.models.map(row => row.id));
    } else assert.deepEqual(value, listing);
    const narrowed = modelListing(inventory, 'google/gemini-2.5-flash-lite');
    assert.deepEqual(tool.toModelOutput(narrowed).value, narrowed);
    const chat = listing.models;
    const image = 'google/gemini-2.5-flash-image';
    const lite = chat.find(row => row.id === 'google/gemini-2.5-flash-lite');
    assert.ok(lite?.name.includes('Flash Lite'));
    assert.equal(lite.tools, true);
    assert.equal(lite.structured, true);
    assert.match(lite.details, /\$0\.1 .*\$0\.4/);
    assert.ok(inventory.models.some(row => row.id === image));
    assert.equal(chat.some(row => row.id === image), false);
    if (provider === 'gateway') {
      const { modelCommand } = await import('../scripts/models.mjs');
      const search = chat.find(row => row.structured === false).id;
      const contains = result => result.models.some(row => row.id === search);
      const request = role => tool.execute(tool.inputSchema.parse({ operation: 'list', provider, search, role }));
      const command = ['list', '--provider', provider, '--search', search];
      assert.equal(contains(await request()), false);
      assert.equal(contains(await modelCommand([...command, '--role', 'deep'])), true);
      assert.equal(contains(await request('deep')), true);
      assert.equal(contains(await modelCommand(command)), false);
      const prior = process.env.JOBBER_QUICK_MODEL;
      try {
        process.env.JOBBER_QUICK_MODEL = 'gpt-4.1';
        assert.equal(contains(await request()), true);
        assert.equal(contains(await modelCommand(command)), true);
      } finally {
        if (prior === undefined) delete process.env.JOBBER_QUICK_MODEL;
        else process.env.JOBBER_QUICK_MODEL = prior;
      }
    }
    if (provider === 'openrouter')
      assert.ok(languageModels(inventory, 'memory').some(row => row.id === image));
  });
}
