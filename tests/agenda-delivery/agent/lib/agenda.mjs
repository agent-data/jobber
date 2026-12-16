import { Agenda, Job } from 'agenda';
import { PostgresBackend } from '@agendajs/postgres-backend';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

export function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for isolated qualification.`);
  return value;
}
export function event(type, value) {
  appendFileSync(join(required('PROBE_EVIDENCE'), 'events.ndjson'), JSON.stringify({at:new Date().toISOString(),pid:process.pid,type,value})+'\n');
}
export function connection() {
  const backend = new PostgresBackend({connectionString:required('PROBE_DATABASE_URL')});
  const agenda = new Agenda({backend});
  agenda.on('error', error => { event('agenda.error',{message:error.message}); throw error; });
  return {agenda, backend};
}
let store;
export function storage() { return store ??= connection(); }
export async function closeStorage() {
  if (store) { await store.agenda.ready; await store.backend.disconnect(); store = undefined; }
}
export async function savedJob(id) {
  const {agenda} = storage();
  const {jobs} = await agenda.queryJobs({id});
  return jobs[0] ? new Job(agenda,jobs[0]) : null;
}
export function delivery(job) {
  const {application,collection,namespace,payload,record}=job.attrs.data;
  return {application,collection,namespace,payload,occurrence:{scheduleId:String(job.attrs._id),name:record.name,executionId:String(job.attrs._id),scheduledAt:job.attrs.data.scheduledAt}};
}
export function record(job) { return {...job.attrs.data.record,scheduleId:String(job.attrs._id),state:job.attrs.lastFinishedAt?'completed':'active'}; }
const unsupported = async () => { throw new Error('This delivery fixture implements one-shot create/get only.'); };
export const provider = {
  kind:'agenda',
  async create(context, schedule) {
    if (schedule.expression.type !== 'single') throw new Error('The first delivery slice requires a one-shot schedule.');
    const {agenda}=storage();
    const now=Date.now();
    const scheduledAt=new Date(schedule.expression.at+'Z').toISOString();
    const data={scheduledAt,application:context.target.key,collection:context.collection,namespace:context.namespace,payload:schedule.payload,operationId:context.operationId,record:{...schedule,createdAt:now,updatedAt:now}};
    delete data.record.payload;
    const job=agenda.create('eve.occurrence',data).unique({'data.operationId':context.operationId},{insertOnly:true});
    job.schedule(new Date(scheduledAt));
    await job.save();
    event('provider.saved',{id:String(job.attrs._id),data:job.attrs.data,nextRunAt:job.attrs.nextRunAt});
    return record(job);
  },
  async get(context,name) {
    const {agenda}=storage();
    const {jobs}=await agenda.queryJobs({data:{application:context.target.key,collection:context.collection,namespace:context.namespace,record:{name}}});
    return jobs.length ? record(new Job(agenda,jobs[0])) : null;
  },
  list:unsupported,update:unsupported,enable:unsupported,disable:unsupported,invoke:unsupported,delete:unsupported,
};
