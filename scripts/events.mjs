import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { serveEvents } from '../notifications/events-stdio.mjs';
import { configuredDestinations, notificationDestination, sameRecipient } from '../notifications/destination.mjs';
import { createStorage, schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { databaseOperation } from './postgres.mjs';

const {values}=parseArgs({options: {
  connection: { type: 'string' }, home:{type:'string'},'destination-id':{type:'string'}}});
for(const name of ['home','destination-id'])if(!values[name])throw new Error(`--${name} is required. Use the prepared Jobber Events command.`);
const destination=notificationDestination({ ...(values.connection ? { connectionId: values.connection } : {}), kind:'mcp-events',destinationId:values['destination-id']});
const runtime=JSON.parse(readFileSync(join(resolve(values.home),'runtime.json'),'utf8'));
if(runtime.state!=='ready' || !runtime.postgres?.configuration || !configuredDestinations(runtime.notifications).some(item => sameRecipient(item, destination)))
  throw new Error('The recorded Jobber runtime does not select this Events destination. Check status and the selected build.');
// Read native connection metadata only. The host-owned publisher cannot start or migrate storage.
const {uri}=databaseOperation(runtime.postgres.configuration,'connection');
const store=createStorage(schedulerDatabaseUri(uri),{applicationName:'jobber-events',schedule:false,supervise:false,migrate:false});
await serveEvents({store,destination,event:(kind,details)=>console.error(JSON.stringify({at:new Date().toISOString(),event:kind,...details}))});
