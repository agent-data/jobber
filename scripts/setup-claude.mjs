import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { callerUrl } from './connections.mjs';
import { ownedProcess } from './process-identity.mjs';

// Registration only. Read launcher metadata without settings.mjs, which loads .env.
// Native stdin, scope, and credential ownership contracts: ../docs/mcp.md.
if (process.env.JOBBER_HOME === '') throw new Error('JOBBER_HOME must name a directory.');
const home = resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber'));
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    // JSON.parse can include credential text in its error. Name the file instead.
    if (error instanceof SyntaxError) throw new Error(`Invalid JSON in ${path}. Correct that file before registration.`);
    throw error;
  }
}
// A stopped receipt can still name a port that now belongs to another service.
// Reuse the launcher's ownership check before opening the credential file.
const receipt = join(home, 'runtime.json');
const runtime = readJson(receipt);
const url = callerUrl('mcp', runtime);
if (!url || !runtime.eve.process || !ownedProcess(runtime.eve.process, receipt)) {
  throw new Error('No running local Jobber for registration. Start Jobber and check npm run status for this JOBBER_HOME.');
}
const { password } = readJson(join(home, 'connection.json'));
if (typeof password !== 'string' || !password.trim()) {
  throw new Error('The local connection credential is missing or invalid. Check the selected JOBBER_HOME.');
}
const entry = {
  type: 'http',
  url,
  headers: { Authorization: `Basic ${Buffer.from(`jobber-local:${password}`, 'utf8').toString('base64')}` },
};
const result = spawnSync('claude', ['mcp', 'add-json', '--scope', 'user', 'jobber', '-'], {
  input: JSON.stringify(entry), stdio: ['pipe', 'inherit', 'inherit'],
});
if (result.error) throw result.error;
if (result.status === null) throw new Error(`Claude registration ended on signal ${result.signal}. Check its output before retrying.`);
process.exitCode = result.status;
