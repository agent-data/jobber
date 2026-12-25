import { createRequire } from 'node:module';
import { dirname } from 'node:path';

// Version and help can use cached metadata. Load the real commands with the
// CLI's own oclif, stopping before hooks, run() or account access. See optional/README.md.
const [entry, ...ids] = process.argv.slice(2);
const { Config } = createRequire(entry)('@oclif/core');
const config = await Config.load({ root: dirname(dirname(entry)), userPlugins: false, devPlugins: false });
for (const id of ids) {
  const Command = await config.findCommand(id, { must: true }).load();
  if (Command.id !== id || typeof Command.prototype.run !== 'function')
    throw new Error('Invalid Linq command.');
}
