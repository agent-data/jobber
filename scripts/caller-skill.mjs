import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Only these shipped references belong to the caller. See docs/mcp.md.
// Never copy the setup skill, local additions or linked source files.
const source = join(import.meta.dirname, '..', 'skills', 'jobber');
const references = ['a2a.md', 'controls-and-recovery.md', 'openclaw-updates.md', 'received-updates.md'];
const files = [...references.map(name => join('references', name)), 'SKILL.md'];

function complete(path, openclaw = false) {
  // Native OpenClaw installation records source metadata beside the skill.
  const contents = readdirSync(path);
  if (openclaw && contents.includes('.openclaw')) {
    const metadata = join(path, '.openclaw');
    if (!lstatSync(metadata).isDirectory() || readdirSync(metadata).join() !== 'source-origin.json' ||
        !lstatSync(join(metadata, 'source-origin.json')).isFile()) return false;
    contents.splice(contents.indexOf('.openclaw'), 1);
  }
  if (contents.length !== 2 || !lstatSync(join(path, 'references')).isDirectory() ||
      readdirSync(join(path, 'references')).length !== references.length) return false;
  return files.every(name => lstatSync(join(path, name)).isFile());
}

// Native OpenClaw installs the whole directory. Validate its contents
// without reading each source file twice to compare it to itself.
export function callerSkillSource() {
  try { if (lstatSync(source).isDirectory() && complete(source)) return source; }
  catch { /* No install from a missing or unreadable source. */ }
}

export function callerSkill(path, { openclaw = false } = {}) {
  try {
    if (!lstatSync(path, { throwIfNoEntry: false })) return 'absent';
    // A client-supported link to an exact copy is reusable, even though
    // writing through an existing link or directory is never safe.
    if (!complete(path, openclaw)) return 'conflict';
    for (const name of files) {
      const file = join(path, name);
      if (!readFileSync(file).equals(readFileSync(join(source, name)))) return 'conflict';
    }
    return 'match';
  } catch { return 'unknown'; }
}

export function installCallerSkill(path) {
  try {
    if (!callerSkillSource()) return 'unknown';
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    // Reserve the leaf exclusively. Publish the entry point last. Preserve
    // incomplete copies for private review rather than overwriting a retry.
    mkdirSync(path, { mode: 0o700 });
    mkdirSync(join(path, 'references'), { mode: 0o700 });
    for (const name of files) copyFileSync(join(source, name), join(path, name), constants.COPYFILE_EXCL);
    return 'installed';
  } catch { return callerSkill(path); }
}
