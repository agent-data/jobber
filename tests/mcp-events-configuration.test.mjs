import { destinationBindings } from '../notifications/bindings.mjs';
import { notificationSettings, destinationReference } from '../notifications/destination.mjs';
import { schedulerEnvironment } from '../scripts/service-environment.mjs';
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
  assert.equal(existsSync(join(root, 'optional/opencode/package.json')), false);
  assert.throws(() => import.meta.resolve('@opencode-ai/sdk/v2/client'), { code: 'ERR_MODULE_NOT_FOUND' });
  const { startNotifications } = await import('../notifications/worker.mjs');
  assert.equal(typeof startNotifications, 'function');
});

test('a saved OpenCode session stays identifiable for removal and never becomes an Events subscription', async t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-opencode-config-'));
  const run = (...args) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    cwd: root, env: { PATH: process.env.PATH, HOME: home, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home }, encoding: 'utf8',
  });
  assert.equal(run(...setupArgs).status, 0);
  const path = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(path, 'utf8'));
  // User-authored configuration only. This does not simulate a host or receipt.
  const destination = { kind: 'opencode', baseUrl: 'http://127.0.0.1:4096', directory: '/tmp',
    sessionId: 'selected-session', usernameEnv: 'SELECTED_OPENCODE_USERNAME', passwordEnv: 'SELECTED_OPENCODE_PASSWORD' };
  const events = { kind: 'mcp-events', destinationId: 'selected-session' };
  settings.connections = [{ id: 'mcp:opencode', channel: 'mcp' }];
  settings.notifications.destination = destination;
  settings.notifications.destinations = [events];
  writeFileSync(path, JSON.stringify(settings));
  const result = run('config');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).requested.notifications.destination, destination);
  const review = run('setup', '--json');
  assert.doesNotMatch(review.stdout + review.stderr, /selected-session|127\.0\.0\.1:4096/);
  const saved = JSON.parse(review.stdout);
  assert.deepEqual(saved.software, []);
  assert.equal(saved.connections[0].id, 'mcp:opencode');
  const [old, current] = saved.destinations;
  // Captured from the previous preview for the exact saved settings above.
  assert.equal(old.destination_ref, 'destination:6b1f6167f8b0b7d406eedc04f8ef637ff990c7967b342dd14d3c4ba52bde750f');
  assert.equal(old.delivery, 'unavailable');
  assert.deepEqual(old.credentials, []);
  assert.match(old.next, /--remove-destination/);
  assert.equal(current.purpose, 'subscription');
  const status = JSON.parse(run('status').stdout);
  assert.equal(status.destinations[0].delivery, 'unavailable');
  assert.equal(status.destinations[0].software, undefined);
  const withdrawn = run('setup', '--json', '--remove-destination', old.destination_ref);
  assert.deepEqual(JSON.parse(withdrawn.stdout).destinations, [current]);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).notifications.destination, destination);
  const stale = run('setup', '--json', '--software-only', '--feature', 'opencode-updates', '--install');
  assert.equal(stale.status, 1);
  assert.doesNotMatch(stale.stderr, /Installing/);
  assert.match(stale.stdout + stale.stderr, /listed --feature/);

  const authority = notificationSettings(settings.notifications);
  assert.equal(authority.legacyRef, old.destination_ref);
  const previous = process.env.SELECTED_OPENCODE_PASSWORD;
  t.after(() => {
    if (previous === undefined) delete process.env.SELECTED_OPENCODE_PASSWORD;
    else process.env.SELECTED_OPENCODE_PASSWORD = previous;
  });
  process.env.SELECTED_OPENCODE_PASSWORD = 'local input';
  assert.equal(schedulerEnvironment(authority).SELECTED_OPENCODE_PASSWORD, undefined);
  const bindings = destinationBindings();
  await assert.rejects(bindings.resolve(undefined, authority), /removed/);
  await assert.rejects(bindings.validate(destination, authority), /removed/);
  assert.deepEqual(await bindings.resolve(destinationReference(events), authority), events);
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
