import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { HostSandbox } from 'eve/sandbox/host';
import { config } from './config';

export function workspaceEnvironment() {
  const cwd = resolve(config.workspace);
  if (!statSync(cwd).isDirectory()) {
    throw new Error('JOBBER_WORKDIR must name an existing directory. See README.md.');
  }
  // Keep server credentials out of ordinary shell processes. Host tools still
  // have the user's file and process access. See docs/storage.md.
  const { HOME, PATH, LANG, TMPDIR, TZ } = process.env;
  return HostSandbox.environment({ cwd, inheritEnv: false, env: { HOME, PATH, LANG, TMPDIR, TZ } });
}
