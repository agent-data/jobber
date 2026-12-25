import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
test('the base installation loads the delivery worker without the OpenCode client', async () => {
  assert.throws(() => import.meta.resolve('@opencode-ai/sdk/v2/client'), { code: 'ERR_MODULE_NOT_FOUND' });
  const { startNotifications } = await import('../notifications/worker.mjs');
  assert.equal(typeof startNotifications, 'function');
});

test('normal configuration retains an explicitly selected OpenCode session', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-opencode-config-'));
  const run = (...args) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    cwd: root, env: { PATH: process.env.PATH, HOME: home, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home }, encoding: 'utf8',
  });
  assert.equal(run(...setupArgs).status, 0);
  const path = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(path, 'utf8'));
  // User-authored configuration only. This does not simulate a host or receipt.
  const destination = { kind: 'opencode', baseUrl: 'http://127.0.0.1:4096', directory: home,
    sessionId: 'selected-session', usernameEnv: 'SELECTED_OPENCODE_USERNAME', passwordEnv: 'SELECTED_OPENCODE_PASSWORD' };
  settings.notifications.destination = destination;
  writeFileSync(path, JSON.stringify(settings));
  const result = run('config');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).requested.notifications.destination, destination);
  const review = run('setup', '--json');
  assert.doesNotMatch(review.stdout + review.stderr, /selected-session|127\.0\.0\.1:4096/);
  const saved = JSON.parse(review.stdout);
  assert.deepEqual(saved.software.map(item => item.id), ['opencode']);
  assert.match(saved.software[0].features[0].next, /session/);
  const withdrawn = run('setup', '--json', '--remove-destination', saved.destinations[0].destination_ref);
  assert.deepEqual(JSON.parse(withdrawn.stdout).software, []);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).notifications.destination, destination);
});

test('OpenCode cancellation rejects before any host connection', async () => {
  const { openOpenCode } = await import('../notifications/opencode.mjs');
  const reason = new Error('Owned local check cancellation');
  await assert.rejects(openOpenCode({ kind: 'opencode' }, AbortSignal.abort(reason)), error => error === reason);
});


test('Events command preparation preserves selected settings without starting a runtime', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-events-config-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home };
  const run = (script,args=[]) => spawnSync(process.execPath,[script,...args],{cwd:root,env,encoding:'utf8'});
  assert.equal(run('scripts/jobber.mjs',setupArgs).status,0);
  const path=join(home,'config.json'), settings=JSON.parse(readFileSync(path,'utf8'));
  settings.notifications.destination={kind:'mcp-events',destinationId:'selected-events-conversation'};
  writeFileSync(path,JSON.stringify(settings));
  const saved=readFileSync(path,'utf8');
  const prepared=run('scripts/setup-events.mjs');
  assert.equal(prepared.status,0,prepared.stderr);
  const commandPath=join(home,'mcp-events.json'), command=JSON.parse(readFileSync(commandPath,'utf8'));
  assert.equal(command.command,process.execPath);
  assert.deepEqual(command.args,[join(root,'scripts/events.mjs'),'--home',home,'--destination-id','selected-events-conversation']);
  assert.equal(statSync(commandPath).mode&0o777,0o600);
  assert.equal(run('scripts/setup-events.mjs').status,0);
  assert.equal(readFileSync(path,'utf8'),saved);
  assert.equal(existsSync(join(home,'runtime.json')),false);
  command.args[command.args.length-1]='a-different-owned-conversation';
  const previous=JSON.stringify(command);writeFileSync(commandPath,previous);
  assert.notEqual(run('scripts/setup-events.mjs').status,0);
  assert.equal(readFileSync(commandPath,'utf8'),previous);
});
