import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// One runtime file, shared by task preparation, dynamic instructions and final routing.
// See ../scheduling/NOTIFICATION-POLICY.md for lifecycle and freshness contracts.
export async function readNotificationPreferences(workspace) {
  const path = join(workspace, 'notification-preferences.md');
  let content;
  try { content = await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { path, content: content ?? '', available: Boolean(content?.trim()) };
}
export function missingPreferences(path) {
  return { code: 'missing_preferences', message: `No notification preferences are set; dynamic notifications require preferences. Write your guidance to ${path} and retry creating or changing the task. This file is never restored by a wake-up. An already retained update remains unsent; editing preferences does not release it.` };
}
