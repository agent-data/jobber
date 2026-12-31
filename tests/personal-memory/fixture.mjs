import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'eve/client';
import { main } from '../model-catalog.mjs';

const app = join(import.meta.dirname, '../..');
const host = '127.0.0.1';

export async function startFixture(t, stage, { development = false, memory = true } = {}) {
  const root = mkdtempSync(join(process.env.PROBE_DIRECTORY, 'personal-memory-'));
  t.diagnostic(root);
  const path = name => join(root, name);
  const env = {
    HOME: root, JOBBER_HOME: root, TMPDIR: root, EVE_TELEMETRY_DISABLED: '1', NO_COLOR: '1',
    PATH: dirname(process.execPath) + ':/usr/bin:/bin:/usr/sbin:/sbin', OPENAI_BASE_URL: 'http://127.0.0.1:1',
    JOBBER_CONNECTION_PASSWORD: randomBytes(24).toString('hex'),
  };

  // Observe the actual adapter request and drop its socket. No API response is supplied.
  const requests = [];
  let delay;
  function holdDisconnect() {
    const gate = Promise.withResolvers();
    delay = gate.promise;
    return () => { delay = undefined; gate.resolve(); };
  }
  const transport = createServer(async request => {
    let body = '';
    for await (const data of request) body += data;
    requests.push({ path: request.url, body: JSON.parse(body) });
    if (delay) await delay;
    request.socket.destroy();
  });
  const nextRequest = signal => once(transport, 'request', { signal });
  transport.listen(0, host);
  await once(transport, 'listening');
  t.after(() => transport.close());
  env.HINDSIGHT_API_URL = 'http://' + host + ':' + transport.address().port;

  symlinkSync(join(app, 'node_modules'), path('node_modules'), 'dir');
  cpSync(join(app, 'package.json'), path('package.json'));
  cpSync(join(import.meta.dirname, 'agent'), path('agent'), { recursive: true });
  cpSync(join(app, 'agent/agent.ts'), path('agent/agent.ts'));
  cpSync(join(app, 'models'), path('models'), { recursive: true });
  cpSync(join(app, 'scripts/channel-registrations.mjs'), path('scripts/channel-registrations.mjs'));
  if (existsSync(join(app, '.eve/cache/model-catalog.json'))) {
    mkdirSync(path('.eve/cache'), { recursive: true });
    cpSync(join(app, '.eve/cache/model-catalog.json'), path('.eve/cache/model-catalog.json'));
  }
  writeFileSync(path('agent/instructions.md'), 'This check stops before inference.');
  for (const dir of ['lib', 'memory', 'hooks']) {
    if (!memory && dir === 'memory') continue;
    const source = join(app, 'agent', dir);
    if (existsSync(source)) cpSync(source, path('agent/' + dir), { recursive: true });
  }
  cpSync(join(app, 'agent/channels/eve.ts'), path('agent/channels/eve.ts'));
  for (const dir of ['scheduling', 'notifications']) cpSync(join(app, dir), path(dir), { recursive: true });
  mkdirSync(path('.jobber-build'));
  process.env.JOBBER_HOME = root;
  const { defaults } = await import('../../scripts/settings.mjs');
  const config = defaults();
  config.hindsight.url = env.HINDSIGHT_API_URL;
  writeFileSync(path('.jobber-build/config.json'), JSON.stringify(config));
  config.models.main = main;
  writeFileSync(path('config.json'), JSON.stringify(config), { mode: 0o600 });

  await stage?.({ root, env });
  const cli = 'node_modules/eve/bin/eve.js';
  const log = openSync(path('eve.log'), 'a');
  t.after(() => closeSync(log));
  const options = { cwd: root, env, stdio: ['ignore', log, log] };
  if (!development) execFileSync(process.execPath, [cli, 'build'], options);
  let stop;
  t.after(() => stop?.());
  return launch();

  async function launch() {
    const reservation = createServer().listen(0, host);
    await once(reservation, 'listening');
    const port = String(reservation.address().port);
    // Reserve while the old port is occupied. Release the previous process
    // before letting another Eve open its local Workflow directory.
    try { await stop?.(); }
    finally { await reservation[Symbol.asyncDispose](); }
    // Eve's manual schedule dispatch route is dev-only. Neither mode runs the clock.
    const command = development ? ['dev', '--no-ui', '--no-default-extensions'] : ['start', '--no-schedules'];
    const server = spawn(process.execPath, [cli, ...command, '--host', host, '--port', port],
      { ...options, detached: true });
    const exit = once(server, 'exit');
    stop = async () => {
      if (server.exitCode === null && !server.signalCode) process.kill(-server.pid, 'SIGTERM');
      await exit;
      for (let count = 0; count < 50; count++) {
        try { await fetch(url + '/eve/v1/health'); }
        catch (error) { if (error.cause?.code === 'ECONNREFUSED') return; }
        await sleep(100);
      }
      assert.fail('The isolated Eve listener did not shut down.');
    };
    const url = 'http://' + host + ':' + port;
    const client = new Client({ baseUrl: url, auth: {
      basic: { username: 'jobber-local', password: env.JOBBER_CONNECTION_PASSWORD },
    } });
    const deadline = Date.now() + 18000;
    for (;;) {
      assert.ok(server.exitCode === null && Date.now() < deadline, 'Inspect eve.log');
      try {
        await client.health();
        return { root, requests, client, env, url, holdDisconnect, nextRequest, restart: launch };
      } catch (error) {
        if (error.cause?.code !== 'ECONNREFUSED') throw error;
      }
      await sleep(100);
    }
  }
}
