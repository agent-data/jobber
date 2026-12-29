import { linqUpdateConnections, linqRuntimeKeys, configuredDestinations, destinationCredentials } from '../notifications/destination.mjs';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Jobber loads its private .env into the supervisor. Give each native child
// only its own settings, retaining host paths, trust and network configuration.
// https://nodejs.org/api/child_process.html#child_processspawncommand-args-options
export function platformEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(PATH|HOME|TMPDIR|TMP|TEMP|USER|LOGNAME|SHELL|LANG|LC_.*|TZ|XDG_.*|SYSTEMROOT|SSL_CERT_DIR|SSL_CERT_FILE|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|NODE_EXTRA_CA_CERTS|NODE_USE_(SYSTEM_CA|ENV_PROXY)|(?:HTTP|HTTPS|NO|ALL)_PROXY)$/i.test(name)));
}

export function uvExecutable() {
  const home = resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber'));
  const managed = join(home, 'uv', 'uv');
  if (existsSync(managed)) return managed;
  const local = join(home, 'bin', 'uv');
  return existsSync(local) ? local : 'uv';
}

export function schedulerEnvironment(config, eveEnv = process.env) {
  const env = senderEnvironment(configuredDestinations(config).filter(target => target.kind !== 'linq'));
  for (const { registration } of linqUpdateConnections(config)) {
    const { key } = linqRuntimeKeys(registration);
    if (eveEnv[key]) env[key] = eveEnv[key];
  }
  return env;
}

// Each host subprocess receives only its adapter's environment. The worker
// receives the union once, even if several selected chats use one adapter.
export function channelEnvironment(target) {
  return senderEnvironment([target]);
}

function senderEnvironment(targets) {
  const names = new Set(targets.flatMap(destinationCredentials));
  const kinds = new Set(targets.map(target => target.kind));
  return { ...platformEnvironment(), ...Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => names.has(name) || (kinds.has('codex') && name.startsWith('CODEX_')) ||
      (kinds.has('openclaw') && name.startsWith('OPENCLAW_')))) };
}
