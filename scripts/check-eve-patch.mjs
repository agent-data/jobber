import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

// npm can replace installed files, but it cannot restore the release inputs.
// Return the checked manifest for the matching installed-file check.
export function readEvePatch(appRoot) {
  let file = 'patches/eve-1.27.0.json';
  try {
    const expected = JSON.parse(readFileSync(join(appRoot, file), 'utf8'));
    const digest = value => /^[a-f0-9]{64}$/.test(value);
    if (expected.version !== '1.27.0' || expected.patch !== 'distribution/eve+1.27.0.patch' ||
        !digest(expected.patchSha256) || !Object.keys(expected.files).length ||
        Object.entries(expected.files).some(([path, sum]) => !path.startsWith('dist/') || !digest(sum)))
      throw new Error('Invalid Eve patch manifest.');
    file = 'patches/' + expected.patch;
    if (hash(readFileSync(join(appRoot, file))) !== expected.patchSha256)
      throw new Error('Patch differs from the recorded native build.');
    return expected;
  } catch (cause) {
    throw new Error('Restore ' + file + ' from this Jobber release.', { cause });
  }
}

// Only the maintained extension's recorded generated outputs are checked. The normal
// build/start commands call this directly because npm ignore-scripts skips hooks.
// Installation contract and native-build provenance: ../patches/README.md.
export function verifyEvePatch(appRoot, expected = readEvePatch(appRoot)) {
  const remedy = 'Run npm run apply-patches in the Jobber project, then retry. This explicit command also works with npm ignore-scripts enabled.';
  try {
    const actual = JSON.parse(readFileSync(join(appRoot, 'node_modules/eve/package.json'), 'utf8'));
    if (actual.version !== expected.version) throw new Error('Expected Eve ' + expected.version + '; installed ' + actual.version + '. Restore the pinned dependency before applying its patch.');
    for (const [path, sha256] of Object.entries(expected.files)) {
      if (hash(readFileSync(join(appRoot, 'node_modules/eve', path))) !== sha256) throw new Error('The required Eve scheduling, MCP, and Linq corrections are absent or incomplete: ' + path + '.');
    }
  } catch (cause) {
    throw new Error('Jobber requires its maintained Eve scheduling, MCP, and Linq corrections. ' + remedy, { cause });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyEvePatch(fileURLToPath(new URL('../', import.meta.url)));
  console.log('Eve 1.27.0 scheduling, MCP, and Linq corrections: verified recorded native-build outputs.');
}
