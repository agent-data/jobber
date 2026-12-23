import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { receiver } from './receiver.mjs';

if(process.env.JOBBER_HOME==='')throw new Error('JOBBER_HOME must name a directory.');
const home=resolve(process.env.JOBBER_HOME ?? join(homedir(),'.jobber'));
const { destination, path } = receiver(home, 'mcp-events', 'mcp-events');
const entry={command:process.execPath,args:[fileURLToPath(new URL('./events.mjs',import.meta.url)),
  '--home',home,'--destination-id',destination.destinationId,
  ...(destination.connectionId ? ['--connection', destination.connectionId] : [])]};
if(existsSync(path)){
  if(!isDeepStrictEqual(JSON.parse(readFileSync(path,'utf8')),entry))
    throw new Error(`The existing ${path} selects different settings. Preserve and review it before replacement.`);
}else writeFileSync(path,JSON.stringify(entry,null,2)+'\n',{flag:'wx',mode:0o600});
console.log(`Prepared ${path}. This did not register or launch a host.\n`+
  'Use its command and args with a compatible modern MCP Events consumer.\n'+
  'Read skills/jobber-setup/references/mcp-events.md. Save the first active cursor before notifications begin.');
