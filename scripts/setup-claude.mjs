import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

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
const runtime = readJson(join(home, 'runtime.json'));
if (typeof runtime.eve?.url !== 'string' || !runtime.eve.url) {
  throw new Error('The runtime record has no Eve URL. Run npm run status for the selected JOBBER_HOME.');
}
const { password } = readJson(join(home, 'connection.json'));
if (typeof password !== 'string' || !password.trim()) {
  throw new Error('The local connection credential is missing or invalid. Check the selected JOBBER_HOME.');
}
const entry = {
  type: 'http',
  url: new URL('/eve/v1/mcp', runtime.eve.url).href,
  headers: { Authorization: `Basic ${Buffer.from(`jobber-local:${password}`, 'utf8').toString('base64')}` },
};
const result = spawnSync('claude', ['mcp', 'add-json', '--scope', 'user', 'jobber', '-'], {
  input: JSON.stringify(entry), stdio: ['pipe', 'inherit', 'inherit'],
});
if (result.error) throw result.error;
if (result.status === null) throw new Error(`Claude registration ended on signal ${result.signal}. Check its output before retrying.`);
process.exitCode = result.status;
