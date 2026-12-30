// Native pg0 lifecycle; legacy setting aliases and ownership contracts: ../docs/storage.md.
import { processIdentity } from './process-identity.mjs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { platformEnvironment, uvExecutable } from './service-environment.mjs';

function redactNativeError(message) {
  return message.replace(/postgres(?:ql)?:\/\/[^\s]+/g, value => {
    const url = new URL(value);
    if (url.username || url.password) { url.username = '***'; url.password = ''; }
    return url.href;
  });
}
function checked(file, args, env, options = {}) {
  const result = spawnSync(file, args, { env, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const message = env.PG0_PASSWORD ? result.stderr.replaceAll(env.PG0_PASSWORD, '***') : result.stderr;
    throw new Error(`Managed PostgreSQL command failed (${result.signal ?? result.status}): ${redactNativeError(message)}`);
  }
  return result.stdout;
}
function binary(config, env) {
  if (config.nativeBinary) return config.nativeBinary;
  if (env.PG0_EXECUTABLE) return env.PG0_EXECUTABLE;
  // Compatibility with the existing selected wheel environment. This imports only
  // stdlib distribution metadata, never Hindsight, and uv stays strictly offline.
  return checked(uvExecutable(), ['run', '--offline', '--no-project', '--python', config.discoveryPython,
    '--', 'python', '-B', '-c', 'from importlib.metadata import distribution; print(distribution("pg0-embedded").locate_file("pg0/bin/pg0"))'], env).trim();
}
// pg0 removes stopped metadata before startup. Publish a complete credential
// with the new instance directory before initdb, and keep it across retries.
function bootstrapPassword(directory, previous) {
  const filename = 'bootstrap.password';
  const path = join(directory, filename);
  const existing = lstatSync(directory, { throwIfNoEntry: false });
  if (!existing && !previous.data_dir) {
    const parent = dirname(directory);
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const staging = mkdtempSync(join(parent, '.jobber-'));
    const password = randomBytes(32).toString('hex');
    writeFileSync(join(staging, filename), password, { flag: 'wx', mode: 0o600, flush: true });
    renameSync(staging, directory);
    return password;
  }
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file)
    throw new Error(`Existing PostgreSQL instance at ${directory} has no Jobber bootstrap password. Preserve the directory and restore its matching credentials. See docs/storage.md.`);
  if (!existing.isDirectory() || !file.isFile() || [existing, file].some(entry => entry.uid !== process.getuid() || (entry.mode & 0o077)))
    throw new Error(`Check ownership and permissions on ${directory} (700) and ${filename} (600). Both must belong to your account.`);
  const password = readFileSync(path, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(password))
    throw new Error(`Restore the original PostgreSQL bootstrap password file at ${path} before restarting.`);
  if (previous.data_dir) {
    // A stopped info has no URI. Check the saved pairing before pg0 removes
    // instance.json, so a mismatched restore cannot destroy recovery evidence.
    const state = join(directory, 'instance.json');
    const metadata = lstatSync(state);
    const mismatch = new Error(`Restore the matching PostgreSQL data, metadata and bootstrap password in ${directory} before restarting.`);
    if (!metadata.isFile() || metadata.uid !== process.getuid() || (metadata.mode & 0o077)
      || previous.username !== 'postgres' || previous.database !== 'hindsight') throw mismatch;
    const source = readFileSync(state, 'utf8');
    let saved;
    try { saved = JSON.parse(source); } catch { throw mismatch; }
    if (saved.password !== password || !lstatSync(join(previous.data_dir, 'postgresql.conf'), { throwIfNoEntry: false })?.isFile())
      throw mismatch;
  }
  return password;
}
export function storageSettings(config) {
  return { pg0Home: config.hindsight.pg0Home, pg0Installation: config.hindsight.pg0Installation,
    discoveryPython: config.hindsight.python };
}
// pg0's running flag includes a successful psql SELECT 1. A failed
// health query does not prove that the postmaster has exited.
export function postmaster(dataDirectory) {
  if (!dataDirectory) return;
  const path = join(dataDirectory, 'postmaster.pid');
  let pid;
  try { pid = Number(readFileSync(path, 'utf8').split('\n')[0]); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Cannot verify the PostgreSQL process. Inspect postmaster.pid.');
  return processIdentity(pid);
}

export function databaseOperation(config, operation, { beforeStart, connection } = {}) {
  const env = { ...platformEnvironment(), PG0_EXECUTABLE: process.env.PG0_EXECUTABLE,
    PG0_HOME: config.pg0Home, PG0_INSTALLATION_DIR: config.pg0Installation };
  const nativeBinary = binary(config, env);
  const native = (action, ...args) => checked(nativeBinary, [action, '--name', 'jobber', ...args], env);
  const info = () => JSON.parse(native('info', '--output', 'json'));
  if (operation === 'start') {
    const previous = info();
    if (previous.running || postmaster(previous.data_dir)) throw new Error('The named jobber pg0 instance is already running outside this receipt. Inspect its owner before starting.');
    beforeStart?.();
    const directory = join(config.pg0Home, 'instances', 'jobber');
    const password = bootstrapPassword(directory, previous);
    const args = ['--database', 'hindsight'];
    if (previous.data_dir) args.push('--data-dir', previous.data_dir);
    // pg0 prints the password on success and its initializer may retain a
    // .pgpass in the temp directory or cwd. Restrict both to this instance.
    const file = nativeBinary.includes('/') ? resolve(nativeBinary) : nativeBinary;
    const mask = process.umask(0o077);
    try {
      checked(file, ['start', '--name', 'jobber', ...args], { ...env, PG0_PASSWORD: password, TMPDIR: directory },
        { cwd: directory, stdio: ['ignore', 'ignore', 'pipe'] });
    } finally { process.umask(mask); }
  } else if (operation === 'stop') native('stop');
  else if (!['info', 'connection'].includes(operation)) throw new Error(`Unknown PostgreSQL operation: ${operation}`);
  const current = info();
  if (operation === 'connection') {
    if (!current.uri) throw new Error('The managed PostgreSQL instance has no connection URI.');
    return { uri: current.uri }; // Consumer environment only; never a receipt/log field.
  }
  if (operation === 'start') connection?.(current.uri);
  return { running: current.running, dataDirectory: current.data_dir, port: current.port,
    version: current.version, nativeBinary };
}
