import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Only the maintained extension's recorded generated outputs are checked. The normal
// build/start commands call this directly because npm ignore-scripts skips hooks.
// Installation contract and native-build provenance: ../patches/README.md.
export function verifyEvePatch(appRoot) {
  const expected = JSON.parse(readFileSync(join(appRoot, 'patches/eve-1.27.0.json'), 'utf8'));
  const remedy = 'Run npm run apply-patches in the Jobber project, then retry. This explicit command also works with npm ignore-scripts enabled.';
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  try {
    const actual = JSON.parse(readFileSync(join(appRoot, 'node_modules/eve/package.json'), 'utf8'));
    if (actual.version !== expected.version) throw new Error('Expected Eve ' + expected.version + '; installed ' + actual.version + '. Restore the pinned dependency before applying its patch.');
    if (hash(readFileSync(join(appRoot, 'patches', expected.patch))) !== expected.patchSha256) throw new Error('The maintained Eve distribution patch is missing or differs from its recorded native build.');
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
