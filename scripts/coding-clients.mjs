import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify, isDeepStrictEqual } from 'node:util';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, dirname, isAbsolute } from 'node:path';
import { checkPrivate, replacePrivate } from '../models/private-files.mjs';
import { callerSkill } from './caller-skill.mjs';

// User configuration only. Never give a client Jobber's loaded environment,
// invoke a shell or forward client diagnostics (which may contain headers).
export function clientProcess(shell, signal, names = []) {
  const keep = ['HOME', 'PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', ...names];
  const env = Object.fromEntries(keep.filter(key => shell[key] !== undefined).map(key => [key, shell[key]]));
  return { env, cwd: env.HOME, signal, timeout: 30000 };
}

export async function clientOutput(command, args, options) {
  return (await promisify(execFile)(command, args, options)).stdout.trim();
}

export function codingProfile(app, shell) {
  const root = app === 'codex' ? shell.CODEX_HOME ?? join(shell.HOME, '.codex') :
    join(shell.XDG_CONFIG_HOME ?? join(shell.HOME, '.config'), 'opencode');
  if (isAbsolute(root) && !/[\x00-\x1f\x7f]/.test(root))
    return join(root, app === 'codex' ? 'config.toml' : 'opencode.json');
}

export function codingSkill(app, shell, profile) {
  const shared = join(shell.HOME, '.agents/skills/jobber');
  if (app === 'codex') return { path: shared, skill: callerSkill(shared) };
  const local = join(dirname(profile), 'skills/jobber');
  for (const path of [local, shared, join(shell.HOME, '.claude/skills/jobber')]) {
    const skill = callerSkill(path);
    if (skill !== 'absent') return { path, skill };
  }
  return { path: local, skill: 'absent' };
}

// Codex CLI 0.144.3. One private stdio session, no thread, tool invocation,
// reload or OAuth. See docs/mcp.md#codex-and-opencode for the protocol.
async function codex({ shell, profile, signal, entry, write }) {
  const options = clientProcess(shell, signal, ['CODEX_HOME', 'XDG_CONFIG_HOME']);
  const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
    ...options, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const messages = lines[Symbol.asyncIterator]();
  child.on('error', () => lines.close());
  child.stdin.on('error', () => lines.close());
  let id = 0;
  async function request(method, params) {
    child.stdin.write(JSON.stringify({ id: ++id, method, params }) + '\n');
    for (;;) {
      const { done, value } = await messages.next();
      if (done) throw new Error('No confirmation from Codex.');
      const reply = JSON.parse(value);
      if (reply.id === id) return reply.result;
    }
  }
  const value = { url: entry.url, http_headers: entry.headers };
  async function read() {
    const settings = await request('config/read', { includeLayers: true, cwd: options.cwd });
    const users = settings.layers.filter(layer => layer.name.type === 'user');
    const user = users[0];
    if (users.length !== 1 || user.name.file !== profile || user.name.profile || !user.version ||
        user.disabledReason || settings.config.profile) return {};
    checkPrivate(profile);
    const saved = user.config.mcp_servers?.jobber;
    const effective = settings.config.mcp_servers?.jobber;
    const origins = Object.entries(settings.origins).filter(([key]) =>
      key === 'mcp_servers.jobber' || key.startsWith('mcp_servers.jobber.'));
    if (origins.some(([, origin]) => origin.name?.file !== profile)) return {};
    if (saved === undefined && effective === undefined && !origins.length)
      return { state: 'absent', version: user.version };
    if (isDeepStrictEqual(saved, value) && effective?.url === value.url &&
        isDeepStrictEqual(effective.http_headers, entry.headers) && effective.enabled &&
        effective.environment_id === 'local' && !effective.env_http_headers && !effective.bearer_token_env_var)
      return { state: 'match', version: user.version };
    return { state: 'conflict' };
  }
  try {
    if (!await request('initialize', { clientInfo: { name: 'jobber', title: 'Jobber', version: '0.1.0' } })) return;
    child.stdin.write('{"method":"initialized","params":{}}\n');
    const before = await read();
    if (before.state !== 'absent' || !write) return before.state;
    const reply = await request('config/value/write', { keyPath: 'mcp_servers.jobber', value,
      mergeStrategy: 'replace', filePath: profile, expectedVersion: before.version });
    const after = await read();
    if (after.state !== 'match') return after.state;
    return reply?.status === 'ok' && reply.filePath === profile && !reply.overriddenMetadata &&
      reply.version === after.version ? 'saved' : 'match';
  } finally {
    child.stdin.end();
    await closed;
    lines.close();
  }
}

function privateText(path) {
  checkPrivate(path);
  try { return readFileSync(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

// The v2 add command replaces entries and does not expose oauth:false.
// Edit only unambiguous plain JSON that round trips byte for byte. Other
// formats, overlays or concurrent changes need the owner's private editor.
async function openCode({ shell, profile, signal, entry, write }) {
  if (shell.OPENCODE_CONFIG || shell.OPENCODE_CONFIG_CONTENT || shell.OPENCODE_CONFIG_DIR) return;
  const options = clientProcess(shell, signal, ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']);
  if (!/^(?:opencode )?v?2\.\d+\.\d+\b/.test(await clientOutput('opencode', ['--version'], options))) return;
  const root = dirname(profile);
  if (await clientOutput('opencode', ['debug', 'paths', 'config'], options) !== root) return;
  const alternate = profile + 'c';
  const auth = join(root, 'jobber.auth');
  const header = entry.headers.Authorization;
  const value = { type: 'remote', url: entry.url, oauth: false, headers: { Authorization: '{file:jobber.auth}' } };
  const original = privateText(profile);
  if (existsSync(alternate)) return;
  const config = original === undefined ? {} : JSON.parse(original);
  const object = item => item && typeof item === 'object' && !Array.isArray(item);
  if (!object(config) || config.mcp !== undefined && !object(config.mcp) ||
      config.mcp?.servers !== undefined && !object(config.mcp.servers) ||
      Object.hasOwn(config.mcp ?? {}, 'jobber')) return 'conflict';
  // In legacy configuration 'servers' can itself be a server. An entry
  // map has server objects as values, never a transport or enabled flag.
  if (Object.values(config.mcp?.servers ?? {}).some(server => !object(server))) return 'conflict';
  const credential = privateText(auth);
  if (credential !== undefined && credential.trim() !== header) return 'conflict';
  const current = config.mcp?.servers?.jobber;
  if (current !== undefined)
    return credential && isDeepStrictEqual(current, value) ? 'match' : 'conflict';
  if (JSON.stringify(config).includes('jobber.auth')) return 'conflict';
  if (!write) return 'absent';
  const indent = original === undefined ? '  ' : original.match(/\n([ \t]+)"/)?.[1] ?? '';
  const suffix = original === undefined ? '\n' : original.slice(original.trimEnd().length);
  if (original !== undefined && JSON.stringify(config, null, indent) + suffix !== original) return;
  ((config.mcp ??= {}).servers ??= {}).jobber = value;
  const next = JSON.stringify(config, null, indent) + suffix;
  if (privateText(profile) !== original || existsSync(alternate)) return;
  if (credential === undefined) replacePrivate(auth, header + '\n', { create: true });
  if (privateText(profile) !== original || existsSync(alternate) || privateText(auth)?.trim() !== header) return;
  replacePrivate(profile, next, { create: original === undefined });
  if (privateText(profile) === next && privateText(auth)?.trim() === header && !existsSync(alternate)) return 'saved';
}

export async function codingRegistration(options) {
  const { app, profile, write } = options;
  const root = dirname(profile);
  checkPrivate(root, true);
  checkPrivate(profile);
  if (!existsSync(root)) {
    if (!write) return 'absent';
    mkdirSync(root, { recursive: true, mode: 0o700 });
  }
  if (realpathSync(root) !== root) return;
  return app === 'codex' ? codex(options) : openCode(options);
}
