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
  const local = resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber'), 'bin', 'uv');
  return existsSync(local) ? local : 'uv';
}

export function schedulerEnvironment(config) {
  return channelEnvironment(config.notifications.destination, config.linq);
}

// A sender subprocess receives only its own channel. The scheduler can own
// another channel and the enrolled phone simultaneously. See docs/linq.md.
export function channelEnvironment(target, linq = null) {
  const names = new Set([target?.usernameEnv, target?.passwordEnv, target?.secretEnv]);
  if (linq || target?.kind === 'linq') names.add('LINQ_API_KEY');
  return { ...platformEnvironment(), ...Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => names.has(name) || (target?.kind === 'codex' && name.startsWith('CODEX_')) ||
      (target?.kind === 'openclaw' && name.startsWith('OPENCLAW_')))) };
}
