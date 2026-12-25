import { linqExecutable } from './optional-software.mjs';

try {
  linqExecutable();
  console.log('Verified the Linq CLI 2.8.0 listener patch and installed output.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
