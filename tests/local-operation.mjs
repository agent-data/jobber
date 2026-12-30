import { parseEnv } from 'node:util';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { Client } from 'eve/client';
import { Client as McpClient, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { checkHindsightLog } from './hindsight-startup-log.mjs';
import { createStorage, schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { databaseOperation } from '../scripts/postgres.mjs';

// A disposable managed installation only. Startup runs the real scheduler.
// Use a fresh home and checkout, without provider credentials or enrollment.
const home = process.env.JOBBER_HOME;
assert.ok(home, 'Set JOBBER_HOME to a disposable directory before running this check.');

// The README exercise launches the installed copy from outside the checkout.
// No JOBBER_HOME override can conceal a broken saved location. See CONTRIBUTING.md.
const installed = process.env.JOBBER_TEST_LAUNCHER === '1';
function invoke(args, env = process.env) {
  if (installed) return spawnSync(join(process.env.HOME, '.local/bin/jobber'), args, {
    cwd: process.env.HOME, env: { ...env, JOBBER_HOME: undefined }, encoding: 'utf8',
  });
  return spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], { env, encoding: 'utf8' });
}

function run(operation, env) {
  const result = invoke([operation], env);
  assert.equal(result.status, 0, `${operation}: ${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

const status = () => JSON.parse(run('status'));
const pids = state => [state.eve, state.hindsight, state.postgres, state.scheduler].map(service => service.process.pid);

// Compare with the setup selection, even if status drops every named caller.
// A shared endpoint needs just one live discovery per launch. See docs/mcp.md.
async function checkCallers(current, expected) {
  assert.deepEqual(current.connections.map(item => item.id).sort(), expected);
  for (const item of current.connections) {
    if (item.channel === 'terminal') continue;
    if (item.channel === 'telegram' || item.channel === 'linq') {
      assert.equal(item.conversation, 'setup needed');
      assert.equal(item.delivery, 'not established');
      continue;
    }
    assert.equal(item.conversation, 'Jobber ready, host unverified');
    assert.equal(item.delivery, 'not established');
    const path = item.channel === 'mcp' ? '/eve/v1/mcp' : '/.well-known/agent-card.json';
    assert.equal(item.url, current.eve.url + path);
  }
  const card = current.connections.find(item => item.channel === 'a2a');
  if (card) {
    const response = await fetch(card.url, { redirect: 'error' });
    assert.equal(response.status, 200);
    const info = await response.json();
    assert.deepEqual(info.supportedInterfaces, [
      { protocolBinding: 'JSONRPC', protocolVersion: '1.0', url: current.eve.url + '/eve/v1/a2a' },
    ]);
    assert.equal(info.securitySchemes.basic.httpAuthSecurityScheme.scheme, 'Basic');
    assert.equal(info.capabilities.pushNotifications, false);
  }
  const mcp = current.connections.find(item => item.channel === 'mcp');
  if (mcp) {
    const client = new McpClient({ name: 'managed-discovery', version: '1.0.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), {
        requestInit: { headers: { authorization: localAuthorization() }, redirect: 'error' },
      }));
      assert.match(client.getInstructions(), /Jobber.*job search[\s\S]+agent_send/);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map(tool => tool.name).sort(),
        ['agent_cancel', 'agent_get', 'agent_send', 'agent_start', 'agent_update']);
    } finally {
      await client.close();
    }
  }
}

async function start(t, timezone, expected, reuse = false) {
  const logPath = join(home, 'logs', 'hindsight.log');
  const offset = !reuse && existsSync(logPath) ? statSync(logPath).size : 0;
  // The installed walkthrough already saved its checked local form input.
  // Supply the same nonsecret input only to this checkout launch child.
  const env = installed && process.env.JOBBER_TEST_SESSION ? process.env : {
    ...process.env, AGENT_DATA_API_KEY: 'local input', NODE_USE_ENV_PROXY: '1',
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost',
  };
  assert.match(run('start', env), /Memory authorization and generation are unverified/);
  const current = status();
  assert.equal(current.state, 'ready');
  assert.equal(current.eve.healthy, true);
  await checkCallers(current, expected);
  assert.equal(current.hindsight.healthy, true);
  assert.equal(current.memoryReadiness.source, 'launch');
  assert.equal(current.memoryReadiness.authorization, 'unverified');
  assert.equal(current.memoryReadiness.generation, 'unverified');
  assert.equal(current.postgres.running, true);
  assert.equal(current.scheduler.lifecycle.state, 'ready');
  // A nested node --test can skip execution. Check only this launch's bytes here.
  await checkHindsightLog(current.hindsight.log, offset, current.postgres.port, { verifyCpu: installed });
  const { status: state, schedule, nextRun, observedAt } = current.dailyWakeUp;
  assert.equal(state, 'active');
  assert.ok(schedule.scheduleId);
  assert.deepEqual(schedule.expression, { type: 'cron', cron: '0 */4 * * *', timezone });
  assert.ok(Date.parse(nextRun) > Date.parse(observedAt));
  t.diagnostic(JSON.stringify({ pids: pids(current), eve: current.eve.url, heartbeat: schedule.scheduleId,
    timing: schedule.expression, nextRun, databases: current.postgres.databases }));
  return current;
}

async function checkStopped(current, expected) {
  const stopped = status();
  assert.equal(stopped.state, 'stopped');
  if (installed) {
    const chat = invoke([]);
    assert.equal(chat.status, 1);
    assert.equal(chat.stderr.trim(), stopped.next);
    assert.equal(status().state, 'stopped');
  }
  assert.equal(stopped.memoryReadiness.source, 'settings');
  assert.deepEqual(stopped.connections.map(item => item.id).sort(), expected);
  assert.ok(!stopped.connections.some(item => ['mcp', 'a2a'].includes(item.channel) && item.url));
  // No host executable is needed to refuse a stale port.
  const registration = spawnSync(process.execPath, ['scripts/setup-claude.mjs'], {
    encoding: 'utf8', env: { JOBBER_HOME: home, PATH: join(home, 'no-hosts') },
  });
  assert.notEqual(registration.status, 0);
  assert.match(registration.stderr, /No running local Jobber/);
  assert.equal(stopped.scheduler.lifecycle.state, 'closed');
  assert.equal(stopped.scheduler.connectionsRemaining, 0);
  assert.equal(stopped.shutdownErrors.length, 0);
  assert.equal(stopped.postgres.running, false);
  assert.equal(existsSync(join(current.postgres.dataDirectory, 'postmaster.pid')), false);
  for (const pid of pids(current)) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  for (const url of [current.eve.url, current.hindsight.url, `tcp://127.0.0.1:${current.postgres.port}`]) {
    const address = new URL(url);
    await new Promise((resolve, reject) => {
      const socket = createConnection({ host: address.hostname, port: Number(address.port) });
      socket.once('connect', () => { socket.end(); reject(new Error('Stopped service still accepts connections at ' + address.host)); });
      socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
    });
  }
}

function localAuthorization() {
  const { password } = JSON.parse(readFileSync(join(home, 'connection.json'), 'utf8'));
  return 'Basic ' + Buffer.from('jobber-local:' + password).toString('base64');
}

// Use Jobber's existing discovery interface, including last observation. A
// redirected or declined wizard must leave every previous session untouched.
async function terminalDestinations(current) {
  const { uri } = databaseOperation(current.postgres.configuration, 'connection');
  const store = createStorage(schedulerDatabaseUri(uri), {
    applicationName: 'jobber-terminal-check', schedule: false, supervise: false, migrate: false,
  });
  try { return await store.notifications.destinations.list({ terminalOwner: 'jobber-local' }); }
  finally { await store.close(); }
}

// The terminal route verifies the saved binding and live admission on resume.
// A snapshot alone can still succeed for a stranded session.
async function terminalSession(baseUrl, sessionId) {
  const authorization = localAuthorization();
  const response = await fetch(baseUrl + '/eve/v1/terminal/session', {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }), redirect: 'error',
  });
  assert.equal(response.status, 200);
  const { id } = await response.json();
  assert.ok(id);
  if (sessionId) assert.equal(id, sessionId);
  return new Client({ baseUrl, headers: { authorization } }).sessions.attach(id);
}

test('repeated start reuses managed services and a restart preserves the heartbeat and terminal session', async t => {
  const initial = status();
  const sessionId = installed && process.env.JOBBER_TEST_SESSION;
  assert.equal(initial.state, sessionId ? 'ready' : 'stopped', 'Use only a separate test installation.');
  if (installed) {
    assert.equal(initial.home, home);
    if (!sessionId) assert.match(initial.next, /jobber' start$/);
    assert.equal(JSON.parse(run('config')).project, process.cwd() + '/');
  }
  const { requested, built, pendingBuild, credentials } = JSON.parse(run('config'));
  const expected = (process.env.JOBBER_TEST_CONNECTIONS?.split(',') ?? requested.connections.map(item => item.id)).sort();
  assert.deepEqual(requested.connections.map(item => item.id).sort(), expected);
  assert.equal(pendingBuild, false, 'Build the isolated checkout before starting this check.');
  assert.equal(built.hindsight.mode, 'managed');
  assert.ok(built.runtime.workflowData.startsWith(home + '/') && built.hindsight.pg0Home.startsWith(home + '/'));
  assert.deepEqual(built.connections.map(item => item.id), expected.filter(id => id === 'terminal'));
  if (sessionId) {
    // Only the two literal form entries in this isolated offline install.
    const form = parseEnv(readFileSync(join(home, '.env'), 'utf8'));
    assert.ok(Object.keys(form).length === 2 && form.OPENAI_API_KEY === 'local input' &&
      form.AGENT_DATA_API_KEY === 'local input' && process.env.NODE_USE_ENV_PROXY === '1' &&
      process.env.HTTPS_PROXY === 'http://127.0.0.1:1');
    delete credentials.OPENAI_API_KEY;
    delete credentials.AGENT_DATA_API_KEY;
  }
  assert.ok(!built.linq && !built.notifications.destination && !built.notifications.destinations.length &&
    built.connections.every(item => ['terminal', 'mcp', 'a2a'].includes(item.channel) ||
      (['linq', 'telegram'].includes(item.channel) && !item.linq && !item.telegram && !item.registration)) &&
    !Object.values(credentials).some(Boolean),
    'Use a disposable home and shell without provider keys or notification channels.');
  const config = readFileSync(join(home, 'config.json'), 'utf8');
  let restarted;
  try {
    if (!sessionId) {
      const receipt = join(home, 'runtime.json');
      const before = existsSync(receipt) && readFileSync(receipt);
      const missing = invoke(['start']);
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /agent-data/);
      assert.deepEqual(existsSync(receipt) && readFileSync(receipt), before);
    }
    const first = await start(t, built.scheduling.timezone, expected, Boolean(sessionId));
    // A genuine receipt copied from a running installation still points
    // to its live process. Reject the different home before opening a key.
    const other = mkdtempSync(join(home, 'different-home-'));
    copyFileSync(join(home, 'runtime.json'), join(other, 'runtime.json'));
    const registration = spawnSync(process.execPath, ['scripts/setup-claude.mjs'], {
      encoding: 'utf8', env: { JOBBER_HOME: other, PATH: '/usr/bin:/bin', HOME: other },
    });
    assert.equal(registration.status, 1);
    assert.match(registration.stderr, /No running local Jobber/);
    const denied = await fetch(`${first.eve.url}/eve/v1/info`);
    assert.equal(denied.status, 401, 'Native built routes must not admit anonymous callers.');
    // A status check must leave an unavailable credential untouched.
    const connection = join(home, 'connection.json');
    renameSync(connection, connection + '.held');
    try {
      assert.equal(status().dailyWakeUp.code, 'missing_credential');
      assert.equal(existsSync(connection), false);
    } finally {
      renameSync(connection + '.held', connection);
    }
    const info = JSON.parse(run('remote-info'));
    assert.equal(info.kind, 'eve-agent-info');
    assert.equal(info.mode, 'production');
    assert.ok(info.tools.static.some(tool => tool.name === 'review_deep'));
    assert.equal(info.sandbox.provider, 'host');
    // Reusing a ready instance needs no new credentials in this shell.
    assert.match(run('start'), /Memory authorization and generation are unverified/);
    // Live review never opens another chat. A standalone check uses the ordinary client.
    const original = await terminalDestinations(first);
    const wizard = spawnSync(process.env.JOBBER_HINDSIGHT_PYTHON ?? 'python3',
      ['tests/wizard-pty.py', 'running'], { encoding: 'utf8', env: { ...process.env, TERM: 'xterm-256color' } });
    assert.equal(wizard.status, 0, wizard.stderr);
    assert.deepEqual(await terminalDestinations(first), original);
    if (!sessionId) {
      const chat = spawnSync('python3', ['tests/wizard-pty.py', 'chat'], { encoding: 'utf8', env: { ...process.env, TERM: 'xterm-256color' } });
      assert.equal(chat.status, 0, chat.stderr);
    }
    const [opened, ...retained] = await terminalDestinations(first);
    assert.deepEqual(retained, sessionId ? [] : original);
    if (sessionId) assert.equal(opened.conversation_ref, sessionId);
    assert.equal(opened.last_observation.source, sessionId ? 'resumed' : 'created');
    const reused = status();
    assert.equal(reused.state, 'ready');
    assert.deepEqual(pids(reused), pids(first));
    assert.deepEqual(reused.dailyWakeUp.schedule, first.dailyWakeUp.schedule);

    const session = await terminalSession(first.eve.url, opened.conversation_ref);
    const before = await session.snapshot();
    assert.equal(before.session.sessionId, session.id);
    assert.deepEqual(before.events, []);
    // A redirected interactive client must fail before creating a destination
    // or refreshing a retained one. Eve would otherwise reject it too late.
    const active = await terminalDestinations(first);
    for (const args of [[], ['--resume', session.id]]) {
      const redirect = spawnSync(process.execPath, ['scripts/jobber.mjs', 'connect', ...args], { encoding: 'utf8' });
      assert.equal(redirect.status, 1);
      assert.equal(redirect.stdout, '');
      assert.match(redirect.stderr, /interactive terminal/i);
      if (args.length) assert.ok(redirect.stderr.includes('--session ' + session.id));
      assert.deepEqual(await terminalDestinations(first), active);
    }
    assert.ok(existsSync(join(first.workflowData, 'world.db')), 'The native session must be stored outside source.');
    const readyReceipt = readFileSync(first.scheduler.receipt);
    run('stop');
    await checkStopped(first, expected);
    assert.ok(existsSync(first.workflowData), 'Stop must preserve native state.');

    restarted = await start(t, built.scheduling.timezone, expected);
    assert.notEqual(restarted.eve.process.pid, first.eve.process.pid);
    assert.equal(restarted.workflowData, first.workflowData);
    assert.equal(restarted.postgres.dataDirectory, first.postgres.dataDirectory);
    assert.deepEqual(restarted.postgres.databases, first.postgres.databases);
    assert.deepEqual(restarted.memory, first.memory);
    assert.deepEqual(restarted.dailyWakeUp.schedule, first.dailyWakeUp.schedule);
    // A real earlier ready receipt cannot speak for this worker. Restore the
    // current record even when status incorrectly reports a healthy worker.
    const { receipt } = restarted.scheduler;
    renameSync(receipt, receipt + '.current');
    try {
      writeFileSync(receipt, readyReceipt, { flag: 'wx', mode: 0o600 });
      const stale = status();
      assert.equal(stale.scheduler.running, true);
      assert.equal(stale.state, 'incomplete');
      assert.equal(stale.scheduler.lifecycle, null);
    } finally { renameSync(receipt + '.current', receipt); }
    assert.equal(status().state, 'ready');
    const resumed = await terminalSession(restarted.eve.url, session.id);
    const after = await resumed.snapshot();
    assert.equal(after.session.sessionId, before.session.sessionId);
    assert.deepEqual(after.events, before.events);
    t.diagnostic(`Resumed idle terminal ${resumed.id} with ${after.events.length} events.`);
    await resumed.end();
  } finally {
    run('stop');
  }
  await checkStopped(restarted, expected);
  assert.ok(readFileSync(join(home, 'config.json'), 'utf8') === config, 'Settings must survive both stops.');
});
