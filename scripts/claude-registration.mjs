// No Jobber settings import here. The standalone helper never loads .env.
// See docs/mcp.md#private-claude-registration for the native stdin contract.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { checkPrivate } from '../models/private-files.mjs';

export function claudeTarget(shell) {
  const { HOME, CLAUDE_CONFIG_DIR: override, PATH } = shell;
  if (!HOME || !PATH || !isAbsolute(HOME) || override !== undefined && !isAbsolute(override) ||
      /[\x00-\x1f\x7f]/.test(override ?? HOME)) return;
  // Setting the default directory explicitly still changes the user file.
  const root = override ?? join(HOME, '.claude');
  return { root, profile: join(override ?? HOME, '.claude.json') };
}

export async function registerClaude(shell, entry, signal) {
  if (shell.CLAUDECODE || !claudeTarget(shell)) return 'unavailable';
  const env = Object.fromEntries(Object.entries(shell).filter(([name]) =>
    /^(HOME|PATH|TMPDIR|TMP|TEMP|LANG|LC_ALL|CLAUDE_CONFIG_DIR|CLAUDE_CODE_CONFIG_LOCK_WAIT_MS|CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC|DISABLE_TELEMETRY|DISABLE_AUTOUPDATER)$/.test(name)));
  // No inherited diagnostics, shell expansion or credential in argv.
  const child = spawn('claude', ['mcp', 'add-json', '--scope', 'user', 'jobber', '-'], {
    env, cwd: env.HOME, stdio: ['pipe', 'pipe', 'ignore'], signal,
  });
  let output = '';
  let failed = false;
  child.stdout.setEncoding('utf8').on('data', text => { output = (output + text).slice(-1024); });
  child.on('error', () => { failed = true; });
  child.stdin.on('error', () => { failed = true; });
  const closed = new Promise(resolve => child.once('close', resolve));
  child.stdin.end(JSON.stringify(entry));
  const status = await closed;
  if (!child.pid) return 'unavailable';
  return !failed && status === 0 && output.trim() === 'Added http MCP server jobber to user config'
    ? 'saved' : 'uncertain';
}

// Only explicit recovery may open the selected user file. Do not call
// mcp get/list here. Project precedence, probes and redaction make them
// unsuitable for confirming the exact user grant. Never return raw data.
export function recoverClaude(profile, expected) {
  try {
    checkPrivate(profile);
    const config = JSON.parse(readFileSync(profile, 'utf8'));
    const entries = config?.mcpServers;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return 'unknown';
    if (!Object.hasOwn(entries, 'jobber')) return 'absent';
    const current = entries.jobber;
    if (!current || typeof current !== 'object' || typeof current.url !== 'string') return 'unknown';
    if (current.url !== expected.url || !['http', 'streamable-http'].includes(current.type)) return 'conflict';
    // Dynamic headers can override a matching static credential. Recovery
    // is read-only and must never execute the owner's helper.
    if (Object.hasOwn(current, 'headersHelper')) return 'unknown';
    const auth = current.headers?.Authorization;
    if (typeof auth !== 'string' || !/^Basic [a-zA-Z0-9+/]+=*$/.test(auth)) return 'unknown';
    return auth === expected.headers.Authorization ? 'match' : 'conflict';
  } catch (error) {
    return error.code === 'ENOENT' ? 'absent' : 'unknown';
  }
}
