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

// Detached workers lead both a session and a process group. macOS ps -g
// selects the group. Linux procps selects the numeric session. Filter by
// group in both cases. Never inspect arguments or process environments.
export function groupMembers(leader) {
  if (!Number.isSafeInteger(leader.pid) || leader.pid <= 1 || leader.group !== leader.pid)
    throw new Error('Recorded service does not own its process group. No signal sent.');
  const legacy = leader.startTimeZone === undefined;
  const env = legacy ? platformEnvironment() : { ...platformEnvironment(), TZ: 'UTC0', LC_ALL: 'C' };
  const result = spawnSync('ps', ['-g', String(leader.pid), '-o', 'pid=,pgid=,lstart=,stat=,ppid=,uid=,comm='], { env, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status === 1 && !result.stdout.trim()) return [];
  if (result.status !== 0) throw new Error('Cannot inspect the recorded service group. No signal sent.');
  return result.stdout.trim().split('\n').flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s+(\d+)\s+(\d+)\s+(.+)$/);
    if (!match) throw new Error('Cannot read the service group identity. No signal sent.');
    if (Number(match[2]) !== leader.pid || match[4].startsWith('Z')) return [];
    return [{ pid: Number(match[1]), group: Number(match[2]), startedAt: match[3], parent: Number(match[5]), uid: Number(match[6]), executable: match[7] }];
  });
}
