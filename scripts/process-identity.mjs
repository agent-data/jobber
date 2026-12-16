import { platformEnvironment } from './service-environment.mjs';
import { spawnSync } from 'node:child_process';

// Native ps formats lstart in the reader's timezone/locale, not the process's.
// Keep new receipts canonical; unmarked legacy receipts retain their exact old
// comparison. Contracts, migration and real-process evidence: ../docs/storage.md.
export function processIdentity(pid, { legacyLocalTime = false } = {}) {
  const env = legacyLocalTime ? platformEnvironment() : { ...platformEnvironment(), TZ: 'UTC0', LC_ALL: 'C' };
  const result = spawnSync('ps', ['-p', String(pid), '-o', 'pid=,pgid=,lstart=,comm='], { env, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status === 1 && result.stdout.trim() === '') return null; // Native ps: no such process.
  if (result.status !== 0) throw new Error(`Cannot inspect process ${pid}: ${result.stderr}`);
  const match = result.stdout.trim().match(/^(\d+)\s+(\d+)\s+(.{24})\s+(.+)$/);
  if (!match) throw new Error(`Cannot identify process ${pid} using the host ps output.`);
  return { pid: Number(match[1]), group: Number(match[2]), startedAt: match[3], executable: match[4],
    ...(legacyLocalTime ? {} : { startTimeZone: 'UTC' }) };
}
export function ownedProcess(identity, receiptPath) {
  const legacyLocalTime = identity.startTimeZone === undefined;
  const current = processIdentity(identity.pid, { legacyLocalTime });
  if (current && (current.startedAt !== identity.startedAt || current.group !== identity.group)) {
    if (legacyLocalTime) throw new Error(`Cannot verify ownership of PID ${identity.pid} from its legacy local-time receipt. It will not be signalled. Stop the old runtime using its verified original timezone, then restart Jobber. Inspect ${receiptPath}.`);
    throw new Error(`PID ${identity.pid} belongs to a different process. It will not be signalled. Inspect ${receiptPath}.`);
  }
  return current;
}
