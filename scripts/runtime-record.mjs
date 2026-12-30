// The standalone registration helper must not load Jobber’s .env.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkPrivate } from '../models/private-files.mjs';

if (process.env.JOBBER_HOME === '') throw new Error('JOBBER_HOME must name a directory.');
export const home = resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber'));
export const receiptPath = join(home, 'runtime.json');
// Invalid JSON can include private input in Node's diagnostics. Never
// mistake an unreadable ownership record for a missing installation.
export function readOwnership(path) {
  checkPrivate(path);
  try {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    if (record && typeof record === 'object' && !Array.isArray(record)) return record;
  } catch (error) {
    if (error.code === 'ENOENT') return;
  }
  throw new Error('Cannot read the private ownership record. Inspect ' + path + ' before retrying.');
}
export function runtimeRecord() {
  const record = readOwnership(receiptPath);
  if (!record) return;
  if (record.home !== home || typeof record.appRoot !== 'string' || resolve(record.appRoot) !== resolve(import.meta.dirname, '..'))
    throw new Error('Use the application and home recorded for this installation.');
  return record;
}

export function connectionPassword() {
  const path = join(home, 'connection.json');
  const password = readOwnership(path)?.password;
  if (typeof password !== 'string' || !password.trim()) throw new Error('Restore the private connection.json used to launch Jobber.');
  return password;
}

// Before everReady existed, early login failures could leave only a stopped
// receipt and a startupIssue. Keep ambiguous older returns quiet.
export function previousLaunch(record) {
  return record?.everReady ?? Boolean(record && (!record.startupIssue || record.scheduler));
}
