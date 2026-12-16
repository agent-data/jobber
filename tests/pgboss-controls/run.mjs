import {PgBoss} from 'pg-boss';
import {Client} from 'pg';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync,existsSync,chmodSync,appendFileSync,cpSync,statSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {createServer,connect} from 'node:net';
const root=dirname(fileURLToPath(import.meta.url));
const evidence=process.env.PROBE_EVIDENCE;
const pgBin=process.env.PROBE_PG_BIN;
const probeCase=process.env.PROBE_CASE??'transient';
assert.ok(['transient','terminal','event-error','all','failures'].includes(probeCase),'known qualification case');
const cases=probeCase==='failures'?['invalid-delivery','creator-revoked','lookup-transient']:probeCase==='all'?['terminal','transient','event-error']:[probeCase];
if(!evidence||!pgBin)throw new Error('PROBE_EVIDENCE and PROBE_PG_BIN are required.');
mkdirSync(evidence,{recursive:true});
const repository=join(root,'../..');
for(const file of ['run.mjs','consumer.mjs','package.json','package-lock.json','tsconfig.json','agent']){
 cpSync(join(root,file),join(evidence,'source/tests/pgboss-controls',file),{recursive:true});
}
cpSync(join(repository,'scheduling'),join(evidence,'source/scheduling'),{recursive:true});
const pgData=join(evidence,'postgres');
const password=randomBytes(24).toString('base64url');
const env=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','LC_ALL','USER','SHELL'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
Object.assign(env,{PROBE_CASE:probeCase,PROBE_EVIDENCE:evidence,PROBE_PASSWORD:password,EVE_TELEMETRY_DISABLED:'1',NO_COLOR:'1'});
const result={postgresPids:[],startedAt:new Date().toISOString(),node:process.version,probeCase,steps:[],cleanup:[]};
const processes=new Set();let pgStarted=false;let server;let inspector;let lookupRestored=false;let observer;let locker;
const observe=(type,value)=>appendFileSync(join(evidence,'events.ndjson'),JSON.stringify({at:new Date().toISOString(),pid:process.pid,type,value})+'\n');
const observedStates=new Map();
const save=()=>writeFileSync(join(evidence,'RESULT.json'),JSON.stringify(result,null,2)+'\n');
const events=()=>existsSync(join(evidence,'events.ndjson'))?readFileSync(join(evidence,'events.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
async function freePort(){const s=createServer();await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r)});const port=s.address().port;await new Promise((r,j)=>s.close(e=>e?j(e):r()));return port;}
async function waitUntil(check,description,ms=60000){const end=Date.now()+ms;while(Date.now()<end){const value=await check();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw new Error('Qualification deadline: '+description);}
function launch(label,command,args){const fd=openSync(join(evidence,label+'.log'),'a');const child=spawn(command,args,{cwd:root,env,stdio:['ignore',fd,fd],detached:true});closeSync(fd);const exit=new Promise((r,j)=>{child.once('error',j);child.once('exit',(code,signal)=>r({code,signal}))});const owned={label,child,exit};processes.add(owned);return owned;}
async function command(label,bin,args){const start=Date.now();const p=launch(label,bin,args);const status=await p.exit;processes.delete(p);result.steps.push({label,...status,elapsedMs:Date.now()-start});save();if(status.code!==0)throw new Error(label+' failed; inspect its retained log.');}
async function stop(p){if(!p||!processes.has(p))return;if(p.child.exitCode===null)process.kill(-p.child.pid,'SIGTERM');const status=await p.exit;processes.delete(p);let permissionChecks=0;const absent=await waitUntil(()=>{try{process.kill(-p.child.pid,0);return false;}catch(error){if(error.code==='ESRCH')return true;if(error.code==='EPERM'){permissionChecks++;return false;}throw error;}},'owned process group absent (ESRCH required): '+p.label);result.cleanup.push({label:p.label,pid:p.child.pid,...status,processGroupAbsent:absent,permissionChecks});save();assert.ok(absent,'owned process group closed');}
async function request(path,input){const r=await fetch(env.PROBE_BASE_URL+path,{method:input===undefined?'GET':'POST',headers:{authorization:'Basic '+Buffer.from('schedule-probe:'+password).toString('base64'),'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});if(!r.ok)throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);return r.json();}
async function startServer(label){server=launch(label,process.execPath,['node_modules/eve/bin/eve.js','start','--host','127.0.0.1','--port',String(httpPort),'--no-schedules']);await waitUntil(async()=>{if(server.child.exitCode!==null)throw new Error('Eve exited before ready');try{return await request('/eve/v1/probe/health');}catch(error){if(error.cause?.code==='ECONNREFUSED')return false;throw error;}},'Eve ready');result.steps.push({label,pid:server.child.pid,port:httpPort});save();}
const pgPort=await freePort();const httpPort=await freePort();
Object.assign(env,{PROBE_DATABASE_URL:`postgresql://probe@127.0.0.1:${pgPort}/postgres`,PROBE_BASE_URL:`http://127.0.0.1:${httpPort}`});
const pgStart=async(label)=>{await command(label,join(pgBin,'pg_ctl'),['-D',pgData,'-l',join(evidence,'postgres.log'),'-o',`-h 127.0.0.1 -p ${pgPort} -k /tmp`,'-w','start']);pgStarted=true;result.postgresPids.push(Number(readFileSync(join(pgData,'postmaster.pid'),'utf8').split('\n')[0]));save();};
const pgStop=async(label)=>{await command(label,join(pgBin,'pg_ctl'),['-D',pgData,'-m','fast','-w','stop']);pgStarted=false;};
async function resources(label){
 const client=new Client({connectionString:env.PROBE_DATABASE_URL,application_name:'jobber-controls-resource-snapshot'});await client.connect();
 try{
  const {rows:[database]}=await client.query(`SELECT pg_database_size(current_database())::text AS bytes,
    pg_current_wal_insert_lsn()::text AS wal_lsn,
    (SELECT jsonb_agg(s) FROM (SELECT application_name,state,count(*) FROM pg_stat_activity WHERE datname=current_database() GROUP BY application_name,state) s) AS connections,
    (SELECT jsonb_agg(s) FROM (SELECT relname,pg_total_relation_size(relid)::text AS bytes,n_live_tup FROM pg_stat_user_tables WHERE schemaname IN ('pgboss','jobber_schedule')) s) AS relations`);
  const ps=spawnSync('ps',['-axo','pid=,ppid=,rss=,command='],{encoding:'utf8'});if(ps.status!==0)throw new Error('Owned process RSS snapshot failed.');
  const rows=ps.stdout.trim().split('\n').map(line=>({line,pid:Number(line.trim().split(/\s+/)[0]),ppid:Number(line.trim().split(/\s+/)[1])}));
  const pids=new Set([process.pid,...result.postgresPids,...[...processes].map(p=>p.child.pid)]);
  for(let previous=-1;previous!==pids.size;){previous=pids.size;for(const row of rows)if(pids.has(row.ppid))pids.add(row.pid);}
  (result.resources??=[]).push({label,at:new Date().toISOString(),database,processes:rows.filter(row=>pids.has(row.pid)),nodeMemory:process.memoryUsage(),nodeUsage:process.resourceUsage(),queue:await inspector.getQueue('eve.occurrence')});save();
 }finally{await client.end();}
}
async function control(input){
 const output=await request('/eve/v1/probe/create',input);
 result.steps.push({label:'public.'+input.action,input,output});save();
 assert.equal(output.outcome,'completed','public '+input.action+' completed');
 return output.output;
}
async function qualifyRetention(){
  const intended=new Date(Math.floor(Date.now()/60000)*60000-60000).toISOString();
  const single=await control({action:'create',name:'resume-after-native-retention',expression:{type:'single',at:intended.slice(0,16),timezone:'UTC'},payload:{task:'Reassess this explicitly resumed overdue check.',fault:'none'}});
  const [original]=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  // Only this diagnostic occurrence uses shortened native retention. No timestamps/rows are fabricated.
  const configured=await inspector.update('eve.occurrence',undefined,{id:original.id,deleteAfterSeconds:1});
  assert.equal(configured.updated,1);
  await control({action:'disable',name:single.name});
  const [cancelled]=await inspector.findJobs('eve.occurrence',{id:original.id});
  result.retention={single,original,cancelled,testOnlyDeleteAfterSeconds:1};save();
  await waitUntil(async()=>{await inspector.supervise('eve.occurrence',{reindex:false});return (await inspector.findJobs('eve.occurrence',{id:original.id})).length===0;},'native maintenance removes cancelled occurrence',90000);
  const beforeEnable=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  assert.equal(beforeEnable.length,0);assert.equal((await control({action:'get',name:single.name})).state,'inactive');
  const enabled=await control({action:'enable',name:single.name});
  const afterEnable=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  result.retention={...result.retention,beforeEnable,enabled,afterEnable};save();
  assert.equal(afterEnable.length,1,'public enable admits one wake after native retention removed paused job');
  const restored=afterEnable[0];assert.notEqual(restored.id,original.id);assert.deepEqual(restored.data,original.data);
  await control({action:'enable',name:single.name});
  assert.equal((await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId})).length,1,'already enabled does not duplicate queued wake');
  const consumer=launch('consumer-restored',process.execPath,['consumer.mjs']);
  const callback=await waitUntil(()=>events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===restored.id),'restored automatic callback');
  await waitUntil(async()=>{const [job]=await inspector.findJobs('eve.occurrence',{id:restored.id});return job.state==='completed';},'restored automatic completion');
  await control({action:'enable',name:single.name});
  const afterRepeatedEnable=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  assert.equal(afterRepeatedEnable.length,1,'already enabled completed wake is not submitted again');
  assert.equal(callback.value.occurrence.scheduledAt,intended);assert.equal(callback.value.payload.task,'Reassess this explicitly resumed overdue check.');
  assert.equal(events().filter(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===single.scheduleId).length,1);
  result.retention={...result.retention,callback,afterRepeatedEnable};await resources('after-controls');save();await stop(consumer);result.status='passed';

}
async function qualifyRetryEdit(){
  const intended=new Date(Math.floor(Date.now()/60000)*60000-60000).toISOString();
  const future=new Date(Math.floor(Date.now()/60000)*60000+120000).toISOString();
  const single=await control({action:'create',name:'edit-an-attempted-check',expression:{type:'single',at:future.slice(0,16),timezone:'UTC'},payload:{task:'Original check that attempts before the user edits it.',fault:'one-shot-retry'}});
  const [original]=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  const activeEdit=await control({action:'update',name:single.name,expression:{type:'single',at:future.slice(0,16),timezone:'UTC'}});
  await control({action:'disable',name:single.name});
  const inactiveEdit=await control({action:'update',name:single.name,expression:{type:'single',at:intended.slice(0,16),timezone:'UTC'}});
  const [unattempted]=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  assert.equal(unattempted.id,original.id);assert.equal(unattempted.state,'cancelled');assert.equal(unattempted.startedOn,null);
  assert.deepEqual(unattempted.data.payload,original.data.payload);assert.equal(inactiveEdit.state,'inactive');
  await control({action:'enable',name:single.name});
  result.unattempted={activeEdit,inactiveEdit,original,unattempted};save();
  // Legitimate native retry delay lets the public edit happen between real authored attempts.
  assert.equal((await inspector.update('eve.occurrence',undefined,{id:original.id,retryDelay:30})).updated,1);
  const firstConsumer=launch('consumer-original',process.execPath,['consumer.mjs']);
  const attempted=await waitUntil(async()=>{const [job]=await inspector.findJobs('eve.occurrence',{id:original.id});return job.state==='retry'?job:null;},'authored callback failure leaves real retry');
  await stop(firstConsumer);
  const firstCallback=events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===original.id);
  assert.ok(firstCallback);assert.ok(attempted.startedOn);assert.equal(firstCallback.value.occurrence.scheduledAt,intended);
  const changedTime=new Date(Math.floor(Date.now()/60000)*60000+60000).toISOString();
  const updated=await control({action:'update',name:single.name,expression:{type:'single',at:changedTime.slice(0,16),timezone:'UTC'},payload:{task:'Changed check from the later user edit.',fault:'none'}});
  const jobsAfterEdit=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  const oldAfterEdit=jobsAfterEdit.find(job=>job.id===original.id);
  result.retryEdit={single,original,attempted,firstCallback,updated,changedTime,jobsAfterEdit,oldAfterEdit};save();
  assert.deepEqual(oldAfterEdit.data,attempted.data,'an attempted occurrence keeps its original envelope and intended time');
  assert.equal(oldAfterEdit.state,'cancelled','superseded retry is cancelled through native API');
  const changed=jobsAfterEdit.find(job=>job.id!==original.id);
  assert.ok(changed,'changed work has a distinct occurrence ID');assert.equal(jobsAfterEdit.length,2);
  assert.equal(updated.scheduleId,single.scheduleId);assert.equal(changed.data.scheduledAt,changedTime);
  assert.deepEqual(changed.data.payload.envelope.principal,attempted.data.payload.envelope.principal);
  const consumer=launch('consumer-changed',process.execPath,['consumer.mjs']);
  const callback=await waitUntil(()=>events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===changed.id),'changed work callback',90000);
  await waitUntil(async()=>{const [job]=await inspector.findJobs('eve.occurrence',{id:changed.id});return job.state==='completed';},'changed occurrence completes');
  assert.equal(callback.value.payload.task,'Changed check from the later user edit.');assert.equal(callback.value.occurrence.scheduledAt,changedTime);
  assert.equal(events().filter(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===original.id).length,1,'old retry is not delivered with changed meaning');
  const [oldFinal]=await inspector.findJobs('eve.occurrence',{id:original.id});assert.deepEqual(oldFinal.data,attempted.data);
  result.retryEdit={...result.retryEdit,changed,callback,oldFinal};await resources('after-controls');save();await stop(consumer);result.status='passed';

}
try {
 await command('initdb',join(pgBin,'initdb'),['-D',pgData,'-U','probe','--auth=trust','--no-locale']);
 await pgStart('postgres-first-start');
 await command('build',process.execPath,['node_modules/eve/bin/eve.js','build']);
 await startServer('eve-before-restart');
 let a,b;
 if(!['resume-retention','retry-edit','review-fixes'].includes(process.env.PROBE_CONTROLS_SLICE)){
 a=await control({action:'create',name:'paused-check',expression:{type:'cron',cron:process.env.PROBE_CONTROLS_SLICE==='timing'?'0 0 1 1 *':'* * * * *',timezone:'UTC'},payload:{task:'Respect explicit pause across restart.',fault:'none'}});
 b=await control({action:'create',name:'continuing-check',expression:{type:'cron',cron:'* * * * *',timezone:'UTC'},payload:{task:'Continue independently of another schedule.',fault:'none'}});
 assert.notEqual(a.scheduleId,b.scheduleId);
 assert.deepEqual(await control({action:'get',name:a.name}),a);
 const page=await control({action:'list'});
 assert.deepEqual(new Set(page.data.map(x=>x.scheduleId)),new Set([a.scheduleId,b.scheduleId]));
 }
 inspector=new PgBoss({connectionString:env.PROBE_DATABASE_URL,schedule:false,...(['resume-retention','review-fixes'].includes(process.env.PROBE_CONTROLS_SLICE)?{maintenanceIntervalSeconds:1}:{})});inspector.on('error',error=>{throw error;});await inspector.start();
 await resources('before-controls');
 if(process.env.PROBE_CONTROLS_SLICE==='review-fixes'){
  await qualifyRetention();await qualifyRetryEdit();
 }else if(process.env.PROBE_CONTROLS_SLICE==='resume-retention'){
  await qualifyRetention();
 }else if(process.env.PROBE_CONTROLS_SLICE==='retry-edit'){
  await qualifyRetryEdit();
 }else if(process.env.PROBE_CONTROLS_SLICE==='single-controls'){
  const boundary=Math.floor(Date.now()/60000)*60000;
  const expression=minute=>({type:'single',at:new Date(boundary+minute*60000).toISOString().slice(0,16),timezone:'UTC'});
  const single=await control({action:'create',name:'editable-future-single',expression:expression(4),payload:{task:'Keep my identity and payload through a future update and pause.',fault:'none'}});
  const [original]=await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId});
  const activeUpdate=await control({action:'update',name:single.name,expression:expression(2)});
  assert.equal(activeUpdate.scheduleId,single.scheduleId);assert.equal(activeUpdate.createdAt,single.createdAt);
  const [updated]=await inspector.findJobs('eve.occurrence',{id:original.id});
  assert.equal(updated.startAfter.toISOString(),new Date(boundary+120000).toISOString());
  assert.deepEqual(updated.data.payload,original.data.payload);
  assert.equal((await control({action:'disable',name:single.name})).state,'inactive');
  const pausedUpdate=await control({action:'update',name:single.name,expression:expression(3)});
  assert.equal(pausedUpdate.state,'inactive');assert.equal(pausedUpdate.scheduleId,single.scheduleId);
  const [paused]=await inspector.findJobs('eve.occurrence',{id:original.id});
  assert.equal(paused.state,'cancelled');assert.equal(paused.startAfter.toISOString(),new Date(boundary+180000).toISOString());
  assert.deepEqual(paused.data.payload,original.data.payload);
  const overdue=await control({action:'create',name:'overdue-native-diagnostic',expression:expression(1),payload:{task:'Observe native overdue resume without selecting product policy.',fault:'none'}});
  const [overdueOriginal]=await inspector.findJobs('eve.occurrence',{key:'automatic/'+overdue.scheduleId});
  await control({action:'disable',name:overdue.name});
  result.singleControls={single,original,activeUpdate,updated,pausedUpdate,paused,overdue,overdueOriginal};save();
  await inspector.stop();inspector=undefined;await request('/eve/v1/probe/close',{});await stop(server);await pgStop('postgres-first-stop');
  await pgStart('postgres-second-start');await startServer('eve-after-restart');
  assert.equal((await control({action:'get',name:single.name})).state,'inactive');
  assert.equal((await control({action:'get',name:overdue.name})).state,'inactive');
  inspector=new PgBoss({connectionString:env.PROBE_DATABASE_URL,schedule:false});inspector.on('error',error=>{throw error;});await inspector.start();
  const enabled=await control({action:'enable',name:single.name});assert.equal(enabled.state,'active');
  const [resumed]=await inspector.findJobs('eve.occurrence',{id:original.id});
  assert.equal(resumed.state,'created');assert.equal(resumed.startAfter.toISOString(),paused.startAfter.toISOString());assert.deepEqual(resumed.data,paused.data);
  const consumer=launch('consumer-future-controls',process.execPath,['consumer.mjs']);
  await waitUntil(()=>Date.now()>boundary+62000,'cross diagnostic one-shot due while inactive',65000);
  assert.equal(events().some(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===overdueOriginal.id),false);
  const overdueEnabled=await control({action:'enable',name:overdue.name});
  const overdueCallback=await waitUntil(()=>events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===overdueOriginal.id),'native overdue diagnostic delivery');
  assert.equal(overdueCallback.value.occurrence.scheduledAt,new Date(boundary+60000).toISOString());
  const [overdueResumed]=await inspector.findJobs('eve.occurrence',{id:overdueOriginal.id});
  assert.ok(overdueResumed.startAfter>overdueOriginal.startAfter);
  const callback=await waitUntil(()=>events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===original.id),'updated future one-shot fires after restart',180000);
  assert.equal(callback.value.occurrence.scheduledAt,new Date(boundary+180000).toISOString());
  await waitUntil(async()=>{const [job]=await inspector.findJobs('eve.occurrence',{id:original.id});return job.state==='completed';},'future one-shot native completion');
  const jobs=await inspector.findJobs('eve.occurrence',{data:{scheduleId:single.scheduleId}});assert.equal(jobs.length,1,'controls retain one automatic job identity');
  const finalPublic=await control({action:'get',name:single.name});assert.equal(finalPublic.state,'active');assert.deepEqual(finalPublic.expression,expression(3));
  result.singleControls={...result.singleControls,enabled,resumed,callback,finalPublic,jobs,overdueDiagnostic:{enabled:overdueEnabled,callback:overdueCallback,native:overdueResumed,productPolicySelected:false}};
  await resources('after-controls');save();await stop(consumer);await inspector.stop();inspector=undefined;result.status='passed';
 }else if(process.env.PROBE_CONTROLS_SLICE==='jitter'){
  await control({action:'disable',name:b.name});
  const beforePublic=await control({action:'list'});
  const beforeNative=await inspector.getSchedules('eve.occurrence');
  observer=new Client({connectionString:env.PROBE_DATABASE_URL,application_name:'jobber-controls-jitter-observer'});await observer.connect();
  const counts=async()=>(await observer.query(`SELECT
   (SELECT count(*) FROM jobber_schedule.schedule_definitions) AS definitions,
   (SELECT count(*) FROM pgboss.schedule) AS native_schedules,
   (SELECT count(*) FROM jobber_schedule.schedule_operations) AS receipts`)).rows[0];
  const beforeCounts=await counts();
  const jitter={type:'cron',cron:'*/2 * * * *',timezone:'UTC',jitter:1};
  const rejected=[];
  for(const input of [
   {action:'create',name:'unsupported-jitter',expression:jitter,payload:{task:'Demonstrate the approved unsupported optional jitter response.',fault:'none'}},
   {action:'update',name:a.name,expression:jitter},
   {action:'update',name:b.name,expression:jitter},
  ]){
   const output=await request('/eve/v1/probe/create',input);
   const clientError=events().filter(e=>e.type==='public.client.rejected').at(-1);
   rejected.push({input,output,clientError});result.jitter={rejected,beforePublic,beforeCounts};save();
   assert.equal(output.outcome,'failed','unsupported jitter fails the code-driven public tool');
   assert.match(clientError?.value.message??'',/jitter.*not supported.*omit.*jitter/i,'direct schedules caller receives actionable provider error');
  }
  assert.deepEqual(await control({action:'list'}),beforePublic,'rejected create/update preserve both public definitions including inactive state');
  assert.deepEqual(await inspector.getSchedules('eve.occurrence'),beforeNative,'rejected expressions do not change native schedules');
  const afterCounts=await counts();assert.deepEqual(afterCounts,beforeCounts,'rejection creates no definition or management receipt');
  result.jitter={rejected,beforePublic,beforeNative,beforeCounts,afterCounts};await resources('after-controls');save();
  await observer.end();observer=undefined;await inspector.stop();inspector=undefined;result.status='passed';
 }else if(process.env.PROBE_CONTROLS_SLICE==='replay'){
  const actual=events().filter(e=>e.type==='provider.operation'&&e.value.kind==='create').at(-1).value;
  const beforeNative=await inspector.getSchedules('eve.occurrence');
  const beforePublic=await control({action:'list'});
  const replay=await request('/eve/v1/probe/replay-captured-create',{operationId:actual.context.operationId});
  assert.deepEqual(replay.input,actual.args[0],'replay input is the real captured public create input');
  assert.deepEqual(replay.result,replay.original,'same operation returns original provider result');
  assert.equal(replay.result.scheduleId,b.scheduleId);
  assert.deepEqual(await control({action:'get',name:b.name}),b,'normal public get preserves original identity');
  assert.deepEqual(await control({action:'list'}),beforePublic,'public list contains no duplicate definition');
  const afterNative=await inspector.getSchedules('eve.occurrence');
  assert.deepEqual(afterNative,beforeNative,'native recurrence unchanged by same-operation replay');
  assert.equal(afterNative.filter(row=>row.key===b.scheduleId).length,1);
  observer=new Client({connectionString:env.PROBE_DATABASE_URL,application_name:'jobber-controls-replay-observer'});await observer.connect();
  const counts=await observer.query(`SELECT
    (SELECT count(*) FROM jobber_schedule.schedule_definitions WHERE id=$1) AS definitions,
    (SELECT count(*) FROM pgboss.schedule WHERE name=$2 AND key=$1::text) AS native_schedules,
    (SELECT count(*) FROM jobber_schedule.schedule_operations WHERE operation_id=$3) AS receipts`,[b.scheduleId,'eve.occurrence',actual.context.operationId]);
  assert.deepEqual(counts.rows[0],{definitions:'1',native_schedules:'1',receipts:'1'});
  result.replay={actual,replay,counts:counts.rows[0],beforeNative,afterNative};save();
  await observer.end();observer=undefined;await inspector.stop();inspector=undefined;
  result.status='passed';
 }else if(process.env.PROBE_CONTROLS_SLICE==='single'){
  const instant=new Date(Math.floor(Date.now()/60000)*60000+180000);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant).map(p=>[p.type,p.value]));
  const at=`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  const single=await control({action:'create',name:'future-single',expression:{type:'single',at,timezone:'Asia/Tokyo'},payload:{task:'Run once at the saved future time, retaining that time across a native retry.',fault:'one-shot-retry'}});
  assert.deepEqual((await control({action:'get',name:single.name})).expression,{type:'single',at,timezone:'Asia/Tokyo'});
  const original=(await inspector.findJobs('eve.occurrence',{key:'automatic/'+single.scheduleId}))[0];
  assert.equal(original.startAfter.toISOString(),instant.toISOString(),'named local time maps to independently chosen instant');
  result.oneShot={input:{at,timezone:'Asia/Tokyo'},instant:instant.toISOString(),original};save();
  await control({action:'invoke',name:single.name});
  const consumer=launch('consumer-one-shot',process.execPath,['consumer.mjs']);
  await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===single.scheduleId),'separate manual one-shot callback');
  const retained=(await inspector.findJobs('eve.occurrence',{id:original.id}))[0];
  assert.equal(retained.state,'created');assert.equal(retained.startAfter.toISOString(),original.startAfter.toISOString());assert.deepEqual(retained.data,original.data);
  const manual=events().find(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===single.scheduleId);
  assert.notEqual(manual.value.occurrence.executionId,original.id);
  await control({action:'update',name:b.name,payload:{task:'Observe disable after verification while creator lookup is in progress.',fault:'auth-wait'}});
  const waiting=await waitUntil(()=>events().find(e=>e.type==='schedule.auth.waiting'),'automatic delivery enters awaited creator lookup',90000);
  const disabled=await control({action:'disable',name:b.name});assert.equal(disabled.state,'inactive');
  const disabledAt=new Date().toISOString();
  await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===waiting.value.executionId),'already-in-progress lookup returns to callback');
  const callback=events().find(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===waiting.value.executionId);
  assert.ok(Date.parse(callback.at)>Date.parse(disabledAt),'in-progress verification/auth path can reach callback after disable');
  result.inProgress={waiting,disabledAt,callback,sessionIds:[]};save();
  await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===original.id),'original future one-shot automatic callback',180000);
  await waitUntil(async()=>{const [job]=await inspector.findJobs('eve.occurrence',{id:original.id});return job.state==='completed';},'automatic one-shot native settlement');
  const automaticAttempts=events().filter(e=>e.type==='consumer.attempt'&&e.value.occurrence.executionId===original.id);
  assert.deepEqual(automaticAttempts.map(e=>e.value.retryCount),[0,1],'native automatic callback retries once');
  const automaticCallbacks=events().filter(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===original.id);
  assert.equal(automaticCallbacks.length,2);
  assert.ok(automaticCallbacks.every(e=>e.value.occurrence.scheduledAt===instant.toISOString()),'intended one-shot firing time survives native retry');
  const settled=(await inspector.findJobs('eve.occurrence',{id:original.id}))[0];
  assert.equal(settled.data.scheduledAt,instant.toISOString());
  assert.notEqual(settled.startAfter.toISOString(),instant.toISOString(),'native retry eligibility changed independently of intended firing time');
  result.oneShot.automaticAttempts=automaticAttempts;result.oneShot.automaticCallbacks=automaticCallbacks;
  result.oneShot.publicAfterDelivery=await control({action:'get',name:single.name});
  result.oneShot.jobs=await inspector.findJobs('eve.occurrence',{data:{scheduleId:single.scheduleId}});
  assert.equal(result.oneShot.jobs.length,2,'manual invocation did not consume or duplicate original future occurrence');
  result.nativeJobs=await inspector.findJobs('eve.occurrence');await resources('after-controls');save();
  await stop(consumer);await inspector.stop();inspector=undefined;
  result.status='passed';
 }else if(process.env.PROBE_CONTROLS_SLICE==='timing'){
  observer=new Client({connectionString:env.PROBE_DATABASE_URL,application_name:'jobber-controls-observer'});await observer.connect();
  const originalNative=await inspector.getSchedule('eve.occurrence',a.scheduleId);
  const changed=await control({action:'update',name:a.name,expression:{type:'cron',cron:'* * * * *',timezone:'Asia/Tokyo'}});
  assert.equal(changed.scheduleId,a.scheduleId);assert.equal(changed.createdAt,a.createdAt);assert.equal(changed.state,a.state);assert.equal(changed.name,a.name);
  const changedNative=await inspector.getSchedule('eve.occurrence',a.scheduleId);
  assert.deepEqual(changedNative.data.payload,originalNative.data.payload,'timing-only update preserves opaque creator and payload');
  assert.equal(changedNative.timezone,'Asia/Tokyo');
  const before=await control({action:'get',name:a.name});
  locker=new Client({connectionString:env.PROBE_DATABASE_URL,application_name:'jobber-controls-owned-lock'});await locker.connect();
  await locker.query('BEGIN');
  await locker.query('SELECT key FROM pgboss.schedule WHERE name=$1 AND key=$2 FOR UPDATE',['eve.occurrence',a.scheduleId]);
  const interrupted=request('/eve/v1/probe/create',{action:'update',name:a.name,expression:{type:'cron',cron:'*/2 * * * *',timezone:'UTC'}});
  const blocked=await waitUntil(async()=>{const {rows}=await observer.query("SELECT pid,query,state,wait_event_type,wait_event,xact_start FROM pg_stat_activity WHERE application_name='jobber-controls-provider' AND wait_event_type='Lock'");return rows[0];},'actual native schedule update blocked by owned row lock');
  result.interruption={blocked};save();
  assert.match(blocked.query,/pgboss.*schedule/s,'provider reached native schedule write inside transaction');
  const termination=await observer.query('SELECT pg_terminate_backend($1,5000) AS terminated',[blocked.pid]);
  assert.equal(termination.rows[0].terminated,true);
  const failed=await interrupted;result.interruption.failed=failed;save();
  assert.equal(failed.outcome,'failed','public caller receives interrupted update failure');
  await locker.query('ROLLBACK');await locker.end();locker=undefined;
  assert.deepEqual(await control({action:'get',name:a.name}),before,'interrupted update leaves original public definition');
  assert.deepEqual(await inspector.getSchedule('eve.occurrence',a.scheduleId),changedNative,'interrupted update leaves original native definition');
  const receipt=events().filter(e=>e.type==='provider.operation'&&e.value.kind==='update').at(-1).value.context.operationId;
  assert.equal((await observer.query('SELECT operation_id FROM jobber_schedule.schedule_operations WHERE operation_id=$1',[receipt])).rows.length,0,'rolled back operation has no success receipt');
  const consumer=launch('consumer-rescheduled',process.execPath,['consumer.mjs']);
  await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===a.scheduleId),'rescheduled autonomous callback',90000);
  assert.equal(await control({action:'delete',name:a.name}),true);
  assert.equal(await control({action:'get',name:a.name}),null);
  assert.equal((await control({action:'list'})).data.some(x=>x.scheduleId===a.scheduleId),false);
  await stop(consumer);await inspector.stop();inspector=undefined;await observer.end();observer=undefined;
  await request('/eve/v1/probe/close',{});await stop(server);await pgStop('postgres-first-stop');
  await pgStart('postgres-second-start');await startServer('eve-after-restart');
  assert.equal(await control({action:'get',name:a.name}),null,'deletion survives restart');
  assert.equal((await control({action:'get',name:b.name})).state,'active');
  result.publicRecords={a,b,changed};result.status='passed';
 }else{
 env.PROBE_SCHEDULER_ONLY='1';const scheduler=launch('scheduler-only',process.execPath,['consumer.mjs']);
 const pending=await waitUntil(async()=>{const rows=await inspector.findJobs('eve.occurrence',{queued:true});return rows.find(j=>j.data.scheduleId===a.scheduleId);},'genuine pending automatic occurrence',90000);
 result.pendingAtDisable=pending;save();
 assert.equal((await control({action:'disable',name:a.name})).state,'inactive');
 await stop(scheduler);
 const nextBoundary=Math.floor(Date.now()/60000)*60000+60000;
 await inspector.stop();inspector=undefined;
 await request('/eve/v1/probe/close',{});await stop(server);await pgStop('postgres-first-stop');
 await waitUntil(()=>Date.now()>nextBoundary,'cross due boundary while fully stopped',65000);
 await pgStart('postgres-second-start');await startServer('eve-after-restart');
 assert.equal((await control({action:'get',name:a.name})).state,'inactive');
 assert.equal((await control({action:'get',name:b.name})).state,'active');
 inspector=new PgBoss({connectionString:env.PROBE_DATABASE_URL,schedule:false});inspector.on('error',error=>{throw error;});await inspector.start();
 delete env.PROBE_SCHEDULER_ONLY;const consumer=launch('consumer-after-restart',process.execPath,['consumer.mjs']);
 await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===b.scheduleId),'other recurrence delivers',90000);
 assert.equal(events().filter(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===a.scheduleId).length,0,'paused automatic work stays stopped');
 const beforeInvoke=await inspector.findJobs('eve.occurrence');
 await control({action:'invoke',name:a.name});
 await waitUntil(()=>events().some(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===a.scheduleId),'manual invocation of disabled definition');
 assert.equal((await control({action:'get',name:a.name})).state,'inactive');
 const afterInvoke=await inspector.findJobs('eve.occurrence');
 const manual=afterInvoke.filter(j=>j.data.scheduleId===a.scheduleId&&!beforeInvoke.some(x=>x.id===j.id));
 assert.equal(manual.length,1);assert.notEqual(manual[0].id,pending.id);
 assert.equal((await control({action:'enable',name:a.name})).state,'active');
 await waitUntil(()=>events().filter(e=>e.type==='schedule.run'&&e.value.occurrence.scheduleId===a.scheduleId).length>=2,'enabled future recurrence',90000);
 result.nativeJobs=await inspector.findJobs('eve.occurrence');result.publicRecords={a,b};save();
 await stop(consumer);await inspector.stop();inspector=undefined;
 assert.ok(events().filter(e=>e.type==='occurrence.dispatched').every(e=>e.value.sessionIds.length===0));
 result.status='passed';
 }
} catch(error){result.status='failed';result.error={name:error.name,message:error.message,stack:error.stack};process.exitCode=1;}
finally {
 const errors=[];
 if(locker){try{await locker.query('ROLLBACK');await locker.end();}catch(e){errors.push(e.message);}}
 if(observer){try{await observer.end();}catch(e){errors.push(e.message);}}
 if(probeCase==='failures'&&existsSync(join(evidence,'access','lookup-transient.json')))chmodSync(join(evidence,'access','lookup-transient.json'),0o600);
 if(inspector){try{await inspector.stop();inspector=undefined;}catch(e){errors.push(e.message);}}
 for(const p of [...processes].filter(p=>p!==server)){try{await stop(p);}catch(e){errors.push(e.message);}}
 if(server&&processes.has(server)){try{await request('/eve/v1/probe/close',{});await stop(server);}catch(e){errors.push(e.message);}}
 if(pgStarted){try{await pgStop('postgres-final-stop');}catch(e){errors.push(e.message);}}
 for(const port of [httpPort,pgPort]){const open=await new Promise((resolve,reject)=>{const socket=connect({host:'127.0.0.1',port});socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',error=>{if(error.code==='ECONNREFUSED')resolve(false);else reject(error)});});result.cleanup.push({port,closed:!open});if(open)errors.push('listener remains '+port);}
 result.eventVolume={count:events().length,bytes:existsSync(join(evidence,'events.ndjson'))?statSync(join(evidence,'events.ndjson')).size:0};
 result.cleanupErrors=errors;result.finishedAt=new Date().toISOString();save();if(errors.length)process.exitCode=1;
 console.log(JSON.stringify({status:result.status,error:result.error?.message,cleanupErrors:errors,evidence}));
}
