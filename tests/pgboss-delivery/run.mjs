import {PgBoss} from 'pg-boss';
import {verifyFailures} from './verify-failures.mjs';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync,existsSync,chmodSync,appendFileSync} from 'node:fs';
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
const pgData=join(evidence,'postgres');
const password=randomBytes(24).toString('base64url');
const env=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','LC_ALL','USER','SHELL'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
Object.assign(env,{PROBE_CASE:probeCase,PROBE_EVIDENCE:evidence,PROBE_PASSWORD:password,EVE_TELEMETRY_DISABLED:'1',NO_COLOR:'1'});
const result={postgresPids:[],startedAt:new Date().toISOString(),node:process.version,probeCase,steps:[],cleanup:[]};
const processes=new Set();let pgStarted=false;let server;let inspector;let lookupRestored=false;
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
try {
 if(probeCase==='failures'){
  mkdirSync(join(evidence,'access'));
  for(const fault of cases)writeFileSync(join(evidence,'access',fault+'.json'),JSON.stringify({principalId:'schedule-probe',active:true})+'\n',{mode:0o600});
  observe('access.created',{cases,active:true});
 }
 await command('initdb',join(pgBin,'initdb'),['-D',pgData,'-U','probe','--auth=trust','--no-locale']);
 await pgStart('postgres-first-start');
 await command('build',process.execPath,['node_modules/eve/bin/eve.js','build']);
 await startServer('eve-before-restart');
 const inputs=[];
 for(const fault of cases){
  const input={cron:'* * * * *',task:'Record recurring native identity through eve after a complete fixture restart.',fault};
  const created=await request('/eve/v1/probe/create',input);inputs.push(input);
  result.steps.push({label:'public.create',input,output:created});save();
  assert.equal(created.outcome,'completed','public schedule create completed');
 }
 const savedDefinitions=events().filter(e=>e.type==='provider.saved').map(e=>e.value);result.saved=savedDefinitions;save();
 for(const saved of savedDefinitions){assert.equal(saved.options.missed,'once');assert.equal(saved.options.singletonKey,'occurrence/'+saved.key);}
 const unauthenticated=await fetch(env.PROBE_BASE_URL+'/eve/v1/probe/deliver',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:savedDefinitions[0].key})});
 assert.equal(unauthenticated.status,401,'delivery route requires the owned local credential');result.steps.push({label:'unauthenticated.delivery',status:unauthenticated.status});save();
 if(probeCase==='failures'){
  writeFileSync(join(evidence,'access','creator-revoked.json'),JSON.stringify({principalId:'schedule-probe',active:false})+'\n');
  chmodSync(join(evidence,'access','lookup-transient.json'),0);
  observe('access.changed',{creatorRevoked:true,lookupMode:'000'});
 }
 await request('/eve/v1/probe/close',{});await stop(server);await pgStop('postgres-first-stop');
 assert.equal(events().filter(e=>e.type==='schedule.run').length,0,'no callback before complete fixture restart');
 await pgStart('postgres-second-start');
 await startServer('eve-after-restart');
 const restartIndex=events().length;
 inspector=new PgBoss({connectionString:env.PROBE_DATABASE_URL,schedule:false});inspector.on('error',error=>{throw error;});await inspector.start();
 const consumer=launch('pgboss-after-restart',process.execPath,['consumer.mjs']);
 await waitUntil(async()=>{if(consumer.child.exitCode!==null)throw new Error('Native consumer exited before delivery');const rows=await inspector.findJobs('eve.occurrence');
  if(probeCase==='failures'){
   for(const job of rows){const state=JSON.stringify([job.state,job.retryCount]);if(observedStates.get(job.id)!==state){observedStates.set(job.id,state);observe('native.observed',{id:job.id,state:job.state,retryCount:job.retryCount,completedOn:job.completedOn});}}
   if(!lookupRestored&&events().some(e=>e.type==='schedule.auth.lookup-error')){
    chmodSync(join(evidence,'access','lookup-transient.json'),0o600);lookupRestored=true;observe('access.restored',{lookupMode:'600'});
   }
  }
  return cases.every(fault=>rows.filter(j=>j.data.payload.envelope.payload.fault===fault&&j.state===((probeCase==='failures'||fault==='transient')?'completed':'failed')).length>=2);},'two native recurrences settled after Eve delivery',180000);
 const ps=spawnSync('ps',['-axo','pid=,ppid=,rss=,command='],{encoding:'utf8'});
 if(ps.status!==0)throw new Error('Owned process memory capture failed.');
 const processRows=ps.stdout.trim().split('\n').map(line=>({line,pid:Number(line.trim().split(/\s+/)[0]),ppid:Number(line.trim().split(/\s+/)[1])}));
 const ownedPids=new Set([process.pid,...result.postgresPids,...[...processes].map(p=>p.child.pid)]);
 for(let previous=-1;previous!==ownedPids.size;){previous=ownedPids.size;for(const row of processRows)if(ownedPids.has(row.ppid))ownedPids.add(row.pid);}
 result.resources={at:new Date().toISOString(),nodeMemory:process.memoryUsage(),nodeUsage:process.resourceUsage(),processes:processRows.filter(row=>ownedPids.has(row.pid)),queue:await inspector.getQueue('eve.occurrence')};save();
 await stop(consumer);
 const rows=await inspector.findJobs('eve.occurrence');result.nativeJobs=rows;save();
 const observed=events();const callbacks=observed.filter(e=>e.type==='schedule.run');const attempts=observed.filter(e=>e.type==='consumer.attempt');
 assert.equal(rows.length,cases.length*2,'two independently stored occurrence jobs per definition');
 if(probeCase==='failures'){verifyFailures({rows,observed,inputs,savedDefinitions});}
 else {
 for(const fault of cases){
  const terminal=fault!=='transient';
  const input=inputs.find(i=>i.fault===fault);
  const saved=savedDefinitions.find(d=>d.data.payload.envelope.payload.fault===fault);
  const jobs=rows.filter(j=>j.data.payload.envelope.payload.fault===fault);
  const first=jobs[0],second=jobs[1];assert.notEqual(first.id,second.id);
  assert.equal(first.state,terminal?'failed':'completed');assert.equal(first.retryCount,terminal?2:1);
  assert.equal(second.state,terminal?'failed':'completed');assert.equal(second.retryCount,terminal?2:0);
  const expectedIds=terminal?[first.id,first.id,first.id,second.id,second.id,second.id]:[first.id,first.id,second.id];
  const calls=callbacks.filter(e=>e.value.payload.fault===fault);
  const nativeAttempts=attempts.filter(e=>jobs.some(j=>j.id===e.value.occurrence.executionId));
  assert.deepEqual(calls.map(e=>e.value.occurrence.executionId),expectedIds);
  assert.deepEqual(nativeAttempts.map(e=>e.value.retryCount),terminal?[0,1,2,0,1,2]:[0,1,0]);
  assert.ok(nativeAttempts.every(e=>e.value.retryLimit===2),'native retry limit is unchanged');
  for(const callback of calls){const job=jobs.find(j=>j.id===callback.value.occurrence.executionId);assert.deepEqual(callback.value.payload,{task:input.task,fault});assert.equal(callback.value.auth.principalId,'schedule-probe');assert.equal(callback.value.occurrence.scheduleId,saved.key);assert.equal(callback.value.occurrence.name,saved.data.record.name);assert.equal(callback.value.occurrence.scheduledAt,job.createdOn.toISOString());}
  for(const route of observed.filter(e=>e.type==='route.delivery'&&e.value.occurrence.scheduleId===saved.key))assert.deepEqual(route.value.payload,saved.data.payload,'opaque saved eve payload preserved');
 }
 assert.equal(observed.slice(restartIndex).filter(e=>e.type==='schedule.auth').length,callbacks.length,'saved creator is revalidated for every attempt');
 const starts=observed.flatMap((e,i)=>e.type==='consumer.attempt'?[i]:[]);
 for(let attempt=0;attempt<starts.length;attempt++){
  const segment=observed.slice(starts[attempt],starts[attempt+1]??observed.length);
  const index=type=>{const n=segment.findIndex(e=>e.type===type);assert.notEqual(n,-1,type+' exists for attempt '+attempt);return n;};
  const returned=index('schedule.returned'),awaited=index('schedule.awaited');assert.equal(segment[returned].value.pending,true);assert.ok(returned<awaited,'pending work completes after callback returns');
  const fault=segment[index('schedule.run')].value.payload.fault;
  if(segment.some(e=>e.type==='schedule.authored-fault')){
   assert.ok(awaited<index('schedule.authored-fault'));assert.ok(index('schedule.authored-fault')<index('consumer.delivery.failed'));assert.equal(segment[index('consumer.delivery.failed')].value.status,500);
   assert.equal(segment.filter(e=>e.type==='occurrence.dispatched').length,0,'failed pending work is not dispatched');
   if(attempts[attempt].value.retryCount===2){
    assert.ok(index('schedule.authored-fault')<index('occurrence.failure.started'));
    assert.ok(index('occurrence.failure.started')<index('occurrence.failure.awaited'));
    const finalEvent=fault==='event-error'?'occurrence.failure.authored-fault':'occurrence.failed';
    assert.ok(index('occurrence.failure.awaited')<index(finalEvent));
    assert.ok(index(finalEvent)<index('consumer.delivery.failed'),'failure event is awaited before propagation to the consumer');
    assert.equal(segment.filter(e=>e.type===finalEvent).length,1);
    if(fault==='event-error')assert.equal(segment[index('route.error')].value.message,'Authored occurrence.failed handler fault.','event-handler rejection propagates through the public operation');
   }else assert.equal(segment.filter(e=>e.type==='occurrence.failure.started').length,0,'early retry emits no terminal event');
  }else{assert.ok(awaited<index('occurrence.dispatched'));assert.ok(index('occurrence.dispatched')<index('consumer.returned'));assert.equal(segment.filter(e=>e.type==='occurrence.failure.started').length,0);}
 }
 assert.equal(observed.filter(e=>e.type==='consumer.delivery.failed').length,cases.reduce((n,fault)=>n+(fault==='transient'?1:6),0));
 assert.equal(observed.filter(e=>e.type==='occurrence.dispatched').length,cases.includes('transient')?2:0);
 assert.equal(observed.filter(e=>e.type==='occurrence.failed').length,cases.includes('terminal')?2:0);
 assert.ok(observed.filter(e=>e.type==='occurrence.dispatched').every(e=>e.value.sessionIds.length===0),'code-only callbacks created no sessions');
 }
 await command('retained-jobs',join(pgBin,'psql'),[env.PROBE_DATABASE_URL,'-X','-A','-t','-c',"SELECT jsonb_agg(j) FROM (SELECT id,name,state,retry_count,created_on,started_on,completed_on,singleton_key,data,output FROM pgboss.job WHERE name='eve.occurrence' ORDER BY created_on,id) j"]);
 await inspector.stop();inspector=undefined;result.status='passed';result.callbacks=callbacks;
} catch(error){result.status='failed';result.error={name:error.name,message:error.message,stack:error.stack};process.exitCode=1;}
finally {
 const errors=[];
 if(probeCase==='failures'&&existsSync(join(evidence,'access','lookup-transient.json')))chmodSync(join(evidence,'access','lookup-transient.json'),0o600);
 if(inspector){try{await inspector.stop();inspector=undefined;}catch(e){errors.push(e.message);}}
 for(const p of [...processes].filter(p=>p!==server)){try{await stop(p);}catch(e){errors.push(e.message);}}
 if(server&&processes.has(server)){try{await request('/eve/v1/probe/close',{});await stop(server);}catch(e){errors.push(e.message);}}
 if(pgStarted){try{await pgStop('postgres-final-stop');}catch(e){errors.push(e.message);}}
 for(const port of [httpPort,pgPort]){const open=await new Promise((resolve,reject)=>{const socket=connect({host:'127.0.0.1',port});socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',error=>{if(error.code==='ECONNREFUSED')resolve(false);else reject(error)});});result.cleanup.push({port,closed:!open});if(open)errors.push('listener remains '+port);}
 result.cleanupErrors=errors;result.finishedAt=new Date().toISOString();save();if(errors.length)process.exitCode=1;
 console.log(JSON.stringify({status:result.status,error:result.error?.message,cleanupErrors:errors,evidence}));
}
