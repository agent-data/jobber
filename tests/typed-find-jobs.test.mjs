import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(context.parentURL?.includes('/agent/') && specifier.startsWith('.') && !extname(specifier)
    ? specifier + '.ts' : specifier, context);
} });

test('Jobber criteria preserve extensible labels and an explicit unrestricted date request', async () => {
  const { default: find } = await import('../agent/tools/find_jobs.ts');
  const criteria = { keywords: 'software engineer', location: 'Austin, Texas, United States',
    workplaceTypes: ['remote', 'Remote-first'], employmentTypes: [], posted: null };
  assert.deepEqual(find.inputSchema.parse(criteria), criteria);
  assert.equal('posted' in find.inputSchema.parse({ keywords: criteria.keywords, location: criteria.location }), false);
  assert.equal(find.inputSchema.safeParse({ keywords: criteria.keywords }).success, false);
  assert.equal(find.inputSchema.safeParse({ ...criteria, sources: [] }).success, false);
});

test('research examples are accepted unchanged at the Find tool input boundary', async () => {
  const { default: find } = await import('../agent/tools/find_jobs.ts');
  const examples = readFileSync(new URL('../agent/skills/research-opportunities/references/find-examples.md', import.meta.url), 'utf8');
  const requests = [...examples.matchAll(/```json\n([\s\S]*?)\n```/g)];
  assert.ok(requests.length > 0, 'The research reference must contain executable request examples.');
  for (const [, json] of requests) {
    const request = JSON.parse(json);
    assert.deepEqual(find.inputSchema.parse(request), request, 'No example field should be silently discarded.');
  }
});
