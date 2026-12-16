import { PgBoss } from 'pg-boss';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
export const queue='eve.occurrence';
export function required(name){const value=process.env[name];if(!value)throw new Error(`${name} is required for isolated qualification.`);return value;}
export function event(type,value){appendFileSync(join(required('PROBE_EVIDENCE'),'events.ndjson'),JSON.stringify({at:new Date().toISOString(),pid:process.pid,type,value})+'\n');}
export function connection(schedule){const boss=new PgBoss({connectionString:required('PROBE_DATABASE_URL'),schedule});boss.on('error',error=>{event('pgboss.error',{message:error.message});throw error;});return boss;}
let store;
export async function storage(){if(!store){const boss=connection(false);store={boss,ready:boss.start().then(()=>boss.createQueue(queue,{policy:'exclusive'}))};}await store.ready;return store.boss;}
export async function closeStorage(){if(store){const closing=store;store=undefined;await closing.ready;await closing.boss.stop();}}
// Reversible tuple encoding preserves application/collection/namespace/name boundaries;
// native schedule keys accept the base64url alphabet. See this fixture's README.
function key(context,name){return Buffer.from(JSON.stringify([context.target.key,context.collection,context.namespace,name])).toString('base64url');}
export async function savedJob(id){const boss=await storage();const rows=await boss.findJobs(queue,{id});return rows[0]??null;}
export function delivery(job){const {application,collection,namespace,payload,record,scheduleId}=job.data;return{application,collection,namespace,payload,occurrence:{scheduleId,name:record.name,executionId:job.id,scheduledAt:job.createdOn.toISOString()}};}
function record(row){return{...row.data.record,scheduleId:row.key,createdAt:row.createdOn.getTime(),updatedAt:row.updatedOn.getTime(),state:'active'};}
const unsupported=async()=>{throw new Error('This qualification fixture implements recurring create/get/delivery only.');};
export const provider={
 kind:'pg-boss',
 async create(context,schedule){
  if(schedule.expression.type!=='cron')throw new Error('This candidate fixture exercises recurring cron delivery.');
  const boss=await storage();const scheduleId=key(context,schedule.name);
  const existing=await boss.getSchedule(queue,scheduleId);
  if(existing){if(existing.data.operationId!==context.operationId)throw new Error('Schedule name already belongs to another creation operation.');return record(existing);}
  const data={application:context.target.key,collection:context.collection,namespace:context.namespace,payload:schedule.payload,operationId:context.operationId,scheduleId,record:{name:schedule.name,expression:schedule.expression}};
  await boss.schedule(queue,schedule.expression.cron,data,{key:scheduleId,singletonKey:'occurrence/'+scheduleId,tz:schedule.expression.timezone,missed:'once'});
  const saved=await boss.getSchedule(queue,scheduleId);if(!saved)throw new Error('Native schedule did not persist.');event('provider.saved',saved);return record(saved);
 },
 async get(context,name){const boss=await storage();const saved=await boss.getSchedule(queue,key(context,name));return saved?record(saved):null;},
 list:unsupported,update:unsupported,enable:unsupported,disable:unsupported,invoke:unsupported,delete:unsupported,
};
