import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// This patch has its own directory so the separate Eve-only consumer stays independent.
export function verifyLinqPatch(appRoot, installedRoot = appRoot) {
  const read = path => readFileSync(join(appRoot, path));
  const expected = JSON.parse(read('patches/linq-cli-2.8.0.json'));
  try {
    const installed = JSON.parse(readFileSync(join(installedRoot, 'node_modules/@linqapp/cli/package.json')));
    if (installed.version !== expected.version || hash('sha256', read(expected.patch)) !== expected.patchSha256 ||
        hash('sha256', readFileSync(join(installedRoot, expected.file))) !== expected.sha256)
      throw new Error('The CLI version, patch or listener differs from the recorded installation.');
  } catch (cause) {
    throw new Error('Jobber needs the private Linq handoff. Run npm run apply-patches before starting the listener.', { cause });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  verifyLinqPatch(import.meta.dirname + '/..');
  console.log('Verified the Linq CLI 2.8.0 listener patch and installed output.');
}
