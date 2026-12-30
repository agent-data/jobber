import { constants, copyFileSync, lstatSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Leave an occupied name alone even if it appeared after the installer checked.
// https://nodejs.org/api/fs.html#fscopyfilesyncsrc-dest-mode
const target = process.argv[2];
try {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(new URL('./jobber', import.meta.url), target, constants.COPYFILE_EXCL);
  const info = lstatSync(target, { bigint: true });
  if (info.isFile()) console.log("launcher " + info.dev + ":" + info.ino);
} catch (error) {
  console.error(`Could not add the jobber command at ${target} (${error.code}). Setup can continue.`);
}
