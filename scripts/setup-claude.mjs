import { httpEntry, registerClaude } from './claude-registration.mjs';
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
const result = await registerClaude(process.env, httpEntry(url, password));
if (result !== 'saved') {
  console.error(result === 'unavailable'
    ? 'Use Claude Code 2.1.327 or later in a private terminal outside Claude.'
    : 'Could not confirm the user registration. Check jobber in Claude Code privately before retrying.');
  process.exitCode = 1;
} else console.log('Jobber added to Claude Code.');
