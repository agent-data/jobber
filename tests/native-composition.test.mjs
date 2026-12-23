import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const eve = fileURLToPath(new URL('../node_modules/eve/bin/eve.js', import.meta.url));

test('Eve discovers Jobber’s shared instructions and skills through its public catalog', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  assert.equal(catalog.status, 'ready');
  assert.deepEqual(catalog.skills.toSorted(), ['learn-preferences', 'maintain-search', 'research-opportunities']);
  assert.equal(catalog.instructions, 'instructions.md (system)');
});

test('Eve’s catalog does not claim a static model for a dynamic Jobber agent', () => {
  const env = { ...process.env, EVE_TELEMETRY_DISABLED: '1' };
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env,
    encoding: 'utf8',
  }));
  assert.equal(catalog.status, 'ready');
  assert.equal(catalog.model, null);
});

test('Eve exposes Find, saved evidence, and direct posting details as independent tools', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  for (const name of ['find_jobs', 'find_next_page', 'read_saved_evidence', 'posting_details']) {
    assert.ok(catalog.tools.includes(name), `Missing native tool: ${name}`);
  }
});

test('Eve exposes quick and deep review independently from direct details', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  for (const name of ['review_quick', 'review_deep', 'posting_details']) {
    assert.ok(catalog.tools.includes(name), `Missing native tool: ${name}`);
  }
});

test('Eve exposes saved history without a new source request', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  assert.ok(catalog.tools.includes('list_saved_evidence'), 'Missing native history discovery tool');
});

test('Eve can record user feedback separately from model assessments', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  assert.ok(catalog.tools.includes('record_posting_feedback'), 'Missing native feedback tool');
});

test('Find exposes typed board criteria and native search recovery', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  const schema = catalog.toolInputSchemas.root.find_jobs;
  assert.deepEqual(schema.required.toSorted(), ['keywords', 'location']);
  for (const name of ['workplaceTypes', 'employmentTypes', 'posted', 'sources', 'sort']) assert.ok(schema.properties[name]);
  for (const name of ['query', 'filters', 'mode']) assert.equal(name in schema.properties, false);
  for (const name of ['list_job_sources', 'resume_job_search', 'cancel_job_search']) assert.ok(catalog.tools.includes(name));
});

test('Eve exposes direct assessment recording without requiring delegated review', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot,
    env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
  }));
  assert.ok(catalog.tools.includes('record_posting_assessment'), 'Missing native direct assessment tool');
});

test('Eve exposes the native Linq webhook without requiring phone activation', () => {
  const env = { ...process.env, EVE_TELEMETRY_DISABLED: '1' };
  delete env.LINQ_API_KEY;
  delete env.LINQ_WEBHOOK_SECRET;
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot, env, encoding: 'utf8',
  }));
  assert.equal(catalog.status, 'ready');
  assert.deepEqual(catalog.channels.filter(route => route.name === 'linq').map(route => [route.method, route.urlPath]), [
    ['GET', '/eve/v1/linq'], ['POST', '/eve/v1/linq'],
  ]);
});

test('Eve exposes the conversational model settings control', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot, env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' }, encoding: 'utf8',
  }));
  assert.ok(catalog.tools.includes('model_settings'));
  assert.ok(catalog.toolInputSchemas.root.model_settings);
});

test('Eve discovers one A2A interface and the existing MCP endpoint for trusted callers', () => {
  const catalog = JSON.parse(execFileSync(process.execPath, [eve, 'info', '--json'], {
    cwd: appRoot, env: { ...process.env, EVE_TELEMETRY_DISABLED: '1' }, encoding: 'utf8',
  }));
  const routes = catalog.channels.filter(route => ['a2a', 'mcp'].includes(route.name));
  assert.deepEqual(routes.map(route => route.method + ' ' + route.urlPath).sort(), [
    'DELETE /eve/v1/mcp', 'GET /.well-known/agent-card.json', 'GET /eve/v1/mcp',
    'OPTIONS /.well-known/agent-card.json', 'POST /eve/v1/a2a', 'POST /eve/v1/mcp',
  ]);
});
