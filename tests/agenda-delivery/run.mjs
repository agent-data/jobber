import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {createServer,connect} from 'node:net';
const root=dirname(fileURLToPath(import.meta.url));
const evidence=process.env.PROBE_EVIDENCE;
const pgBin=process.env.PROBE_PG_BIN;
if(!evidence||!pgBin)throw new Error('PROBE_EVIDENCE and PROBE_PG_BIN are required.');
mkdirSync(evidence,{recursive:true});
const pgData=join(evidence,'postgres');
const password=randomBytes(24).toString('base64url');
const env=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','LC_ALL','USER','SHELL'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
Object.assign(env,{PROBE_EVIDENCE:evidence,PROBE_PASSWORD:password,EVE_TELEMETRY_DISABLED:'1',NO_COLOR:'1'});
const result={startedAt:new Date().toISOString(),node:process.version,steps:[],cleanup:[]};
const processes=new Set();let pgStarted=false;let server;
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
const pgStart=async(label)=>{await command(label,join(pgBin,'pg_ctl'),['-D',pgData,'-l',join(evidence,'postgres.log'),'-o',`-h 127.0.0.1 -p ${pgPort} -k /tmp`,'-w','start']);pgStarted=true;};
const pgStop=async(label)=>{await command(label,join(pgBin,'pg_ctl'),['-D',pgData,'-m','fast','-w','stop']);pgStarted=false;};
try {
 await command('initdb',join(pgBin,'initdb'),['-D',pgData,'-U','probe','--auth=trust','--no-locale']);
 await pgStart('postgres-first-start');
 await command('build',process.execPath,['node_modules/eve/bin/eve.js','build']);
 await startServer('eve-before-restart');
 const due=new Date(Math.ceil((Date.now()+8000)/60000)*60000).toISOString();
 const at=due.slice(0,16);
 const input={at,task:'Record the persisted one-shot after a complete fixture restart.'};
 const created=await request('/eve/v1/probe/create',input);
 result.steps.push({label:'public.create',input,output:created});save();
 assert.equal(created.outcome,'completed','public schedule create completed');
 const saved=events().find(e=>e.type==='provider.saved').value;
 result.saved=saved;save();
 const unauthenticated=await fetch(env.PROBE_BASE_URL+'/eve/v1/probe/deliver',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:saved.id})});
 assert.equal(unauthenticated.status,401,'delivery route requires the owned local credential');
 result.steps.push({label:'unauthenticated.delivery',status:unauthenticated.status});save();
 await request('/eve/v1/probe/close',{});await stop(server);await pgStop('postgres-first-stop');
 assert.equal(events().filter(e=>e.type==='schedule.run').length,0,'no callback before restart');
 await pgStart('postgres-second-start');
 await startServer('eve-after-restart');
 const consumer=launch('agenda-after-restart',process.execPath,['consumer.mjs']);
 await waitUntil(()=>events().find(e=>e.type==='consumer.completed'||e.type==='consumer.failed'),'Agenda terminal callback',90000);
 await stop(consumer);
 const observed=events();
 const failure=observed.find(e=>e.type==='consumer.failed');
 assert.equal(failure,undefined,`autonomous delivery failed: ${failure?.value.message}`);
 const callbacks=observed.filter(e=>e.type==='schedule.run');assert.equal(callbacks.length,1,'one autonomous callback observed');
 const callback=callbacks[0];
 assert.deepEqual(observed.find(e=>e.type==='route.delivery').value.payload,saved.data.payload,'opaque saved Eve payload preserved');
 assert.deepEqual(callback.value.payload,{task:input.task});
 assert.equal(callback.value.auth.principalId,'schedule-probe');
 assert.equal(callback.value.occurrence.scheduleId,saved.id);
 assert.equal(callback.value.occurrence.executionId,saved.id);
 assert.equal(callback.value.occurrence.scheduledAt,due);
 assert.equal(callback.value.occurrence.name,saved.data.record.name);
 assert.ok(Date.parse(callback.at)>=Date.parse(due),'callback does not precede intended due');
 const eventIndex=type=>{const index=observed.findIndex(e=>e.type===type);assert.notEqual(index,-1,type+' was observed');return index;};
 const returnedIndex=eventIndex('schedule.returned');
 const awaitedIndex=eventIndex('schedule.awaited');
 const dispatchedIndex=eventIndex('occurrence.dispatched');
 const completedIndex=eventIndex('consumer.completed');
 assert.equal(observed[returnedIndex].value.executionId,saved.id);
 assert.equal(observed[returnedIndex].value.pending,true,'registered work remains pending after the callback returns');
 assert.ok(returnedIndex<awaitedIndex,'callback returns before registered work completes');
 assert.ok(awaitedIndex<dispatchedIndex,'dispatch waits for registered work');
 assert.ok(dispatchedIndex<completedIndex,'Agenda completes after Eve dispatch');
 await command('retained-job',join(pgBin,'psql'),[env.PROBE_DATABASE_URL,'-X','-A','-t','-c',"SELECT jsonb_build_object('id',id,'name',name,'nextRunAt',next_run_at,'lastRunAt',last_run_at,'lastFinishedAt',last_finished_at,'failCount',fail_count,'lockedAt',locked_at,'data',data) FROM agenda_jobs"]);
 result.status='passed';result.callback=callback;
} catch(error){result.status='failed';result.error={name:error.name,message:error.message,stack:error.stack};process.exitCode=1;}
finally {
 const errors=[];
 for(const p of [...processes].filter(p=>p!==server)){try{await stop(p);}catch(e){errors.push(e.message);}}
 if(server&&processes.has(server)){try{await request('/eve/v1/probe/close',{});await stop(server);}catch(e){errors.push(e.message);}}
 if(pgStarted){try{await pgStop('postgres-final-stop');}catch(e){errors.push(e.message);}}
 for(const port of [httpPort,pgPort]){const open=await new Promise((resolve,reject)=>{const socket=connect({host:'127.0.0.1',port});socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',error=>{if(error.code==='ECONNREFUSED')resolve(false);else reject(error)});});result.cleanup.push({port,closed:!open});if(open)errors.push('listener remains '+port);}
 result.cleanupErrors=errors;result.finishedAt=new Date().toISOString();save();if(errors.length)process.exitCode=1;
 console.log(JSON.stringify({status:result.status,error:result.error?.message,cleanupErrors:errors,evidence}));
}
