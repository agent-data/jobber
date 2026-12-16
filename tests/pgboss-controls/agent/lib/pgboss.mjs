import { PgBoss } from 'pg-boss';
import { Pool } from 'pg';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { pgBossScheduleProvider, scheduleDelivery, validateScheduleExpression } from '../../../../scheduling/pgboss.mjs';
export const queue='eve.occurrence';
export function required(name){const value=process.env[name];if(!value)throw new Error(`${name} is required for isolated qualification.`);return value;}
export function event(type,value){appendFileSync(join(required('PROBE_EVIDENCE'),'events.ndjson'),JSON.stringify({at:new Date().toISOString(),pid:process.pid,type,value})+'\n');}
export function connection(schedule){const boss=new PgBoss({connectionString:required('PROBE_DATABASE_URL'),schedule});boss.on('error',error=>{event('pgboss.error',{message:error.message});throw error;});return boss;}
let store;
const capturedCreations=new Map();
async function storage(){
 if(!store){
  const boss=connection(false);const pool=new Pool({connectionString:required('PROBE_DATABASE_URL'),application_name:'jobber-controls-provider'});
  pool.on('error',error=>{event('provider.pool.error',{message:error.message});throw error;});
  const adapter=pgBossScheduleProvider({boss,pool,queue});
  store={boss,pool,adapter,ready:(async()=>{await boss.start();await boss.createQueue(queue,{policy:'exclusive'});await adapter.initialize();})()};
 }
 await store.ready;return store;
}
export async function closeStorage(){if(store){const closing=store;store=undefined;await closing.ready;await closing.boss.stop();await closing.pool.end();}}
export async function savedJob(id){return (await storage()).adapter.savedJob(id);}
export const delivery=scheduleDelivery;
export async function verifyDelivery(input){const valid=await (await storage()).adapter.verifyDelivery(input);event('provider.verified',{executionId:input.occurrence.executionId,valid});return valid;}
// Type-check the reusable provider at Eve's exported contract; no private framework imports.
/** @type {import('eve/schedules').ScheduleProvider} */
export const provider=Object.fromEntries(['create','get','list','update','enable','disable','invoke','delete'].map(kind=>[kind,async(context,...args)=>{
 event('provider.operation',{kind,context:{application:context.target.key,collection:context.collection,namespace:context.namespace,operationId:context.operationId},args});
 const result=await (await storage()).adapter.provider[kind](context,...args);
 if(kind==='create')capturedCreations.set(context.operationId,{context,input:args[0],result});
 event('provider.result',{kind,operationId:context.operationId,result});return result;
}]));
provider.kind='pg-boss';
provider.validateExpression=validateScheduleExpression;

// User-approved supplementary exported-provider seam. The fixture captures real object references
// from a completed public create; callers cannot supply or manufacture provider context/input.
export async function replayCapturedCreation(operationId){
 const captured=capturedCreations.get(operationId);
 if(!captured)throw new Error('No real public creation is captured for this operation ID.');
 const result=await (await storage()).adapter.provider.create(captured.context,captured.input);
 const value={operationId,input:captured.input,original:captured.result,result};
 event('provider.create.replayed',value);
 return value;
}
