import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, readFileSync, writeFileSync, openSync, closeSync, symlinkSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { processIdentity, ownedProcess } from '../scripts/process-identity.mjs';
const source=fileURLToPath(new URL('../',import.meta.url));
const evidence=process.argv[2];
if(!evidence)throw new Error('Pass a new owned evidence directory.');
if(!process.env.PG0_EXECUTABLE||!process.env.PG0_INSTALLATION_DIR)throw new Error('Set PG0_EXECUTABLE and PG0_INSTALLATION_DIR to the existing PostgreSQL installation. This test installs nothing.');
const automatic=process.env.TASK_CHECK_SLICE==='automatic';
if(automatic){
 assert.ok(!existsSync(evidence),'Use a new private directory for the managed restart check.');
 assert.ok(process.env.TASK_CHECK_LINQ_MESSAGE&&process.env.TASK_CHECK_SESSION==='1','Use a retained actor and the no-model hook.');
 assert.ok(!process.env.TASK_CHECK_ORIGINAL&&!process.env.TASK_CHECK_UPGRADE_FROM,'Run the worker on fresh storage without a receiver.');
 assert.ok(process.env.JOBBER_HINDSIGHT_PYTHON&&process.env.HF_HOME&&process.env.HINDSIGHT_API_URL,'Use an isolated cached managed installation.');
}
mkdirSync(evidence,{recursive:true,mode:0o700});
const current=join(evidence,'app');
let project=current;
function copyApp(root,target){
 for(const entry of ['agent','scripts','models','scheduling','notifications','patches','package.json','tsconfig.json'])cpSync(join(root,entry),join(target,entry),{recursive:true});
 symlinkSync(join(source,'node_modules'),join(target,'node_modules'),'dir');
}
copyApp(source,current);
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>! /^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_|PG0_|LINQ_|TELEGRAM_|TASK_CHECK_)/.test(key)));
Object.assign(env,{JOBBER_HINDSIGHT_MODE:'external',JOBBER_HOME:join(evidence,'home'),EVE_TELEMETRY_DISABLED:'1',PG0_EXECUTABLE:process.env.PG0_EXECUTABLE});
if(automatic)Object.assign(env,{
 JOBBER_PORT:'0',JOBBER_HINDSIGHT_MODE:'managed',JOBBER_HINDSIGHT_PYTHON:process.env.JOBBER_HINDSIGHT_PYTHON,
 HINDSIGHT_API_URL:process.env.HINDSIGHT_API_URL,HINDSIGHT_API_LLM_PROVIDER:'none',HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',
});
// Replay the real actor projection only in the private qualification copy.
// Never send a message or read a Linq credential in this fixture.
let phone;
if(process.env.TASK_CHECK_LINQ_MESSAGE){
 const {createLinqAdapter}=await import('../node_modules/eve/dist/src/compiled/@linqapp/chat-sdk-adapter/index.js');
 const {defaultLinqAuth}=await import('eve/channels/linq');
 const adapter=createLinqAdapter({credentials(){throw new Error('This check must run offline.');}});
 const message=adapter.parseMessage(JSON.parse(readFileSync(process.env.TASK_CHECK_LINQ_MESSAGE,'utf8')));
 assert.equal(message.author.isMe,false);
 phone=defaultLinqAuth(message);
 assert.equal(phone.principalType,'user');
 env.PROBE_LINQ_AUTH=JSON.stringify(phone);
}
const run=(file,args)=>{const result=spawnSync(process.execPath,[file,...args],{cwd:project,env,encoding:'utf8'});if(result.error)throw result.error;if(result.status!==0)throw new Error(result.stdout+result.stderr);return result;};
run(join(project,'scripts/jobber.mjs'),setupArgs);
const select=edits=>run('--input-type=module',['--eval',`import {setup} from './scripts/settings.mjs';setup(undefined,${JSON.stringify(edits)})`]);
if(automatic)select({channel:['terminal','linq']});
const config=JSON.parse(readFileSync(join(env.JOBBER_HOME,'config.json'),'utf8'));
if(process.env.TASK_CHECK_ORIGINAL)config.notifications.destination=JSON.parse(readFileSync(process.env.TASK_CHECK_ORIGINAL,'utf8')).destination;
const preferences=join(config.workspace,'notification-preferences.md');
const initialGuidance=readFileSync(preferences,'utf8');
config.hindsight.pg0Home=join(evidence,'pg0');
config.hindsight.pg0Installation=process.env.PG0_INSTALLATION_DIR;
writeFileSync(join(env.JOBBER_HOME,'config.json'),JSON.stringify(config,null,2));
writeFileSync(join(project,'agent/channels/default-probe.ts'),`import {defineChannel,GET,POST} from 'eve/channels';
import {routeAuth,httpBasic} from 'eve/channels/auth';
import {localAuthentication} from '../lib/local-auth';
export default defineChannel({routes:[GET('/eve/v1/default-probe-process',async request=>{
 const auth=await routeAuth(request,localAuthentication);if(auth instanceof Response)return auth;return Response.json({pid:process.pid});
}),POST('/eve/v1/default-probe',async(request,{invokeTool})=>{
 const auth=await routeAuth(request,localAuthentication);if(auth instanceof Response)return auth;
 const {tool,input}=await request.json();return Response.json(await invokeTool(tool,input,{auth}));
}),POST('/eve/v1/default-probe-other',async(request,{invokeTool})=>{
 const auth=await routeAuth(request,httpBasic({username:'other-owner',password:process.env.PROBE_OTHER_PASSWORD!}));if(auth instanceof Response)return auth;
 const {tool,input,linq}=await request.json();
 const actor=linq?JSON.parse(process.env.PROBE_LINQ_AUTH!):auth;
 return Response.json(await invokeTool(tool,input,{auth:actor}));
})]});`);
writeFileSync(join(project,'agent/tools/default_probe_controls.ts'),`import {defineTool} from 'eve/tools';
import {schedules} from 'eve/schedules';import {z} from 'zod';import tasks from '../schedules/tasks';
export default defineTool({description:'Code-only public control qualification.',inputSchema:z.object({action:z.string(),name:z.string().optional(),expression:z.any().optional(),payload:z.any().optional()}),
 async execute(input){const c=await schedules(tasks);try{switch(input.action){case 'invoke':await c.invoke(input.name!);return {accepted:true};case 'list':return await c.list({limit:100});case 'get':return await c.get(input.name!);case 'disable':return await c.disable(input.name!);case 'enable':return await c.enable(input.name!);case 'delete':return await c.delete(input.name!);case 'update':return await c.update(input.name!,input.payload===undefined?{expression:input.expression}:{payload:input.payload,...(input.expression===undefined?{}:{expression:input.expression})});case 'create':return await c.create({name:input.name!,expression:input.expression,payload:input.payload});default:throw new Error('Unknown action');}}catch(error){return {rejected:error instanceof Error?error.message:String(error)};}}});`);
if(process.env.TASK_CHECK_SLICE==='routing'){
 assert.equal(process.env.TASK_CHECK_SESSION,'1','Routing requires the no-model hook.');
 assert.ok(!phone&&!config.notifications.destination,'Use isolated terminal sessions only.');
 env.PROBE_INITIAL_REVISION=createHash('sha256').update(initialGuidance).digest('hex');
 cpSync(join(source,'tests/notifications/selection.ts'),join(project,'agent/hooks/selection.ts'));
}
if(process.env.TASK_CHECK_SESSION==='1'){
 // Sharing a schedule never grants access to the creator's transcript. Only
 // this private fixture accepts a second authenticated client as that actor.
 if(phone)writeFileSync(join(project,'agent/channels/eve.ts'),`import {eveChannel} from 'eve/channels/eve';
 import {httpBasic} from 'eve/channels/auth';
 import {localAuthentication} from '../lib/local-auth';
 export default eveChannel({auth:[async (request:Request)=>{
   const owner=await localAuthentication(request);
   if(owner)return {...owner,allowAgentInfo:true};
   const caller=await httpBasic({username:'probe-phone',password:process.env.PROBE_OTHER_PASSWORD!})(request);
   return caller?JSON.parse(process.env.PROBE_LINQ_AUTH!):null;
 }]});`);
 // Qualification copies omit external memory entirely; no service is simulated.
 unlinkSync(join(project,'agent/memory/hindsight.ts'));
 mkdirSync(join(project,'agent/hooks'),{recursive:true});
 writeFileSync(join(project,'agent/hooks/routing_probe.ts'),`import {defineHook} from 'eve/hooks';
 export default defineHook({events:{'turn.started'(_event,ctx){
  ctx.emitData('task-notification-context',JSON.parse(JSON.stringify({channel:ctx.channel,session:{schedule:ctx.session.schedule??null,caller:ctx.session.auth.current}})));
  ctx.cancel('No-model native task context qualification');
 }}});`);
 writeFileSync(join(project,'agent/tools/routing_policy_probe.ts'),`import {defineTool} from 'eve/tools';import {z} from 'zod';
 import {prepareNotificationRouting,requestedNotificationRef} from '../lib/notification-routing';
 export default defineTool({description:'Evaluate policy against the captured native context; never persist a notification.',inputSchema:z.object({context:z.any(),proposedRef:z.string().optional()}),async execute({context,proposedRef}){return {requested:requestedNotificationRef(context,proposedRef),...await prepareNotificationRouting(context,proposedRef)};}});`);
}
const authoredSlice=process.env.TASK_CHECK_SLICE==='authored';
const authoredPath=join(project,'agent/schedules/fixed-search.ts');
const authoredDefinition="import {defineSearchSchedule} from '../lib/scheduled-search';\nexport default defineSearchSchedule({name:'Weekly retained search',cron:'17 9 * * 1',timezone:'America/Mexico_City',intent:'Reconsider saved postings using my current preferences.',notification:{mode:'dynamic'}});\n";
if(authoredSlice){
 // Legitimate authored input, never executed. The native fixed clock is disabled.
 mkdirSync(join(project,'agent/schedules'),{recursive:true});
 writeFileSync(authoredPath,authoredDefinition);env.EVE_SCHEDULES_DISABLED='1';
}
const build=run(join(project,'scripts/jobber.mjs'),['build']);writeFileSync(join(evidence,'build.log'),build.stdout+build.stderr);
const {databaseOperation}=await import(join(source,'scripts/postgres.mjs'));
const upgradeFrom=process.env.TASK_CHECK_UPGRADE_FROM;
if(upgradeFrom){
 assert.ok(phone&&process.env.TASK_CHECK_SESSION==='1','Upgrade needs a retained actor and isolated session verification.');
 project=join(evidence,'previous');
 copyApp(upgradeFrom,project);
 for(const path of ['agent/channels/default-probe.ts','agent/tools/default_probe_controls.ts'])cpSync(join(current,path),join(project,path));
 const currentHome=env.JOBBER_HOME;
 env.JOBBER_HOME=join(evidence,'previous-home');
 run(join(project,'scripts/jobber.mjs'),setupArgs);
 const priorBuild=run(join(project,'scripts/jobber.mjs'),['build']);
 env.JOBBER_HOME=currentHome;
 writeFileSync(join(evidence,'previous-build.log'),priorBuild.stdout+priorBuild.stderr);
}
const storage={pg0Home:config.hindsight.pg0Home,pg0Installation:config.hindsight.pg0Installation,nativeBinary:env.PG0_EXECUTABLE};
let child;let serverIdentity;
let database=false;
const events=[];
let url;
let password=randomBytes(24).toString('base64url');
const otherPassword=randomBytes(24).toString('base64url');
let auth='Basic '+Buffer.from('jobber-local:'+password).toString('base64');
const operate=command=>run(join(project,'scripts/jobber.mjs'),[command]);
const status=()=>JSON.parse(operate('status').stdout);
async function start(){
 if(automatic){
  env.PROBE_OTHER_PASSWORD=otherPassword;
  operate('start');
  const current=status();
  assert.equal(current.state,'ready');
  password=JSON.parse(readFileSync(join(env.JOBBER_HOME,'connection.json'),'utf8')).password;
  auth='Basic '+Buffer.from('jobber-local:'+password).toString('base64');
  url=current.eve.url;
  events.push({stage:'managed-start',worker:current.scheduler.lifecycle,connections:current.connections});
  return current;
 }
 const {prepareScheduler}=await import(join(project,'scheduling/runtime.mjs'));
 const started=databaseOperation(storage,'start');database=true;events.push({stage:'postgres-start',...started});
 const {uri}=databaseOperation(storage,'connection');await prepareScheduler(uri);
 const server=createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise(resolve=>server.close(resolve));
 Object.assign(env,{JOBBER_SCHEDULER_DATABASE_URL:uri,JOBBER_CONNECTION_PASSWORD:password,PROBE_OTHER_PASSWORD:otherPassword,JOBBER_NOTIFICATIONS_CONFIG:JSON.stringify({...config.notifications,connections:config.connections})});
 const fd=openSync(join(evidence,'eve.log'),'a',0o600);child=spawn(process.execPath,[join(project,'node_modules/eve/bin/eve.js'),'start','--host','127.0.0.1','--port',String(port)],{cwd:project,env,detached:true,stdio:['ignore',fd,fd]});closeSync(fd);await once(child,'spawn');
 url='http://127.0.0.1:'+port;
 for(;;){if(child.exitCode!==null)throw new Error('Eve exited');let response;try{response=await fetch(url+'/eve/v1/health')}catch(error){if(error.cause?.code!=='ECONNREFUSED')throw error;}if(response?.ok)break;await delay(100);}
 const identityResponse=await fetch(url+'/eve/v1/default-probe-process',{headers:{authorization:auth}});
 assert.equal(identityResponse.status,200);serverIdentity=processIdentity((await identityResponse.json()).pid);assert.ok(serverIdentity);
 events.push({stage:'owned-eve-process',launcher:child.pid,server:serverIdentity});
}
async function stop(){
 if(automatic){
  operate('stop');
  const current=status();
  events.push({stage:'managed-stop',worker:current.scheduler?.lifecycle,remaining:current.scheduler?.connectionsRemaining});
  assert.equal(current.state,'stopped');
  if(current.scheduler){
   assert.equal(current.scheduler.lifecycle.state,'closed');
   assert.equal(current.scheduler.connectionsRemaining,0);
   assert.equal(current.postgres.running,false);
  }
  return;
 }
 // Eve's launcher exit is not the server's exit. Observe the actual owned server
 // using the existing native identity check; see NOTIFICATION-POLICY.md.
 const exited=child&&child.exitCode===null&&child.signalCode===null?once(child,'exit'):null;
 if(exited)process.kill(-child.pid,'SIGTERM');
 if(serverIdentity){
  if(ownedProcess(serverIdentity,evidence))process.kill(serverIdentity.pid,'SIGTERM');
  for(let i=0;i<50&&ownedProcess(serverIdentity,evidence);i++)await delay(100);
  if(ownedProcess(serverIdentity,evidence)){process.kill(serverIdentity.pid,'SIGKILL');events.push({stage:'owned-eve-force-stop',pid:serverIdentity.pid});}
  for(let i=0;i<50&&ownedProcess(serverIdentity,evidence);i++)await delay(100);
  assert.equal(ownedProcess(serverIdentity,evidence),null);serverIdentity=null;
 }
 if(exited)await exited;
 if(child)events.push({stage:'eve-stopped',code:child.exitCode,signal:child.signalCode});
 if(database){const stopped=databaseOperation(storage,'stop');events.push({stage:'postgres-stop',...stopped});assert.equal(stopped.running,false);database=false;}
}
try{
 const startup=await start();
 const denied=await fetch(url+'/eve/v1/default-probe',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({tool:'daily_wake_up',input:{}})});events.push({stage:'unauthenticated',status:denied.status});assert.equal(denied.status,401);
 async function rawCall(tool,input={},other=false){const response=await fetch(url+(other?'/eve/v1/default-probe-other':'/eve/v1/default-probe'),{method:'POST',headers:{'content-type':'application/json',authorization:other?'Basic '+Buffer.from('other-owner:'+otherPassword).toString('base64'):auth},body:JSON.stringify({tool,input,linq:other==='linq'})});const result=await response.json();events.push({stage:'tool',tool,input,other,result});return result;}
 async function call(tool,input={},other=false){const result=await rawCall(tool,input,other);assert.equal(result.outcome,'completed',JSON.stringify(result));return result.output;}
 async function daily(name){const endpoint=new URL('/eve/v1/schedules/daily-wake-up',url);if(name!==undefined)endpoint.searchParams.set('name',name);
 const response=await fetch(endpoint,{method:name===undefined?'POST':'GET',headers:{authorization:auth}});const result=await response.json();events.push({stage:'product-route',method:name===undefined?'POST':'GET',result});assert.equal(result.outcome,'completed',JSON.stringify(result));return result.output;}
 const init=()=>daily();const control=input=>call('default_probe_controls',input);
 let captured;const admissions=[];
 async function probeOccurrence(name,expectedMode,asPhone=false,alreadyQueued=false){
  if(!alreadyQueued)assert.equal((await control({action:'invoke',name})).accepted,true);
  const {createStorage}=await import(join(source,'scheduling/runtime.mjs'));
  const store=createStorage(env.JOBBER_SCHEDULER_DATABASE_URL,{applicationName:'task-context-probe',schedule:false,supervise:false,migrate:false});
  try{
   await store.boss.start();const [job]=await store.boss.fetch('eve.occurrence');assert.ok(job);
   const response=await fetch(url+'/eve/v1/schedules/deliver',{method:'POST',headers:{'content-type':'application/json',authorization:auth},body:JSON.stringify({id:job.id})});
   const dispatched=await response.json();events.push({stage:'native-dispatch',jobId:job.id,result:dispatched});assert.equal(dispatched.status,'dispatched');
   let admission;
   for(let i=0;i<100&&!admission;i++){
    admission=readFileSync(join(evidence,'eve.log'),'utf8').split('\n').filter(line=>line.startsWith('{')).map(line=>{try{return JSON.parse(line)}catch{return null}}).find(item=>item?.event==='schedule.session.admitted'&&item.occurrenceId===job.id);
    if(!admission)await delay(100);
   }
   assert.ok(admission);admissions.push(admission);const {Client}=await import(join(source,'node_modules/eve/dist/src/client/index.js'));
   const owner=new Client({baseUrl:url,auth:{basic:{username:'jobber-local',password}}});
   if(asPhone)await assert.rejects(async()=>{
    for await(const _ of owner.sessions.attach(admission.sessionId).stream({follow:false,reconnect:false}))assert.fail('Unexpected access to another transcript');
   },{status:404});
   const client=asPhone?new Client({baseUrl:url,auth:{basic:{username:'probe-phone',password:otherPassword}}}):owner;
   let stream=[];
   for(let i=0;i<100;i++){
    stream=[];for await(const event of client.sessions.attach(admission.sessionId).stream({follow:false}))stream.push(event);
    if(stream.some(event=>event.type==='turn.settled'))break;await delay(100);
   }
   assert.equal(stream.filter(event=>event.type.startsWith('model.')).length,0);
   const settled=stream.find(event=>event.type==='turn.settled');assert.ok(settled);assert.equal(settled.data.outcome,'cancelled');
   const data=stream.find(event=>event.type==='data.emitted'&&event.data.kind==='task-notification-context');assert.ok(data);
   captured=data.data.value;assert.equal(captured.channel.metadata.notification.mode,expectedMode);
   assert.equal(captured.session.schedule.occurrenceId,job.id);assert.equal(captured.channel.metadata.provenance.instance,name);
   events.push({stage:'native-context',admission,context:captured,settled,modelCalls:0});
   writeFileSync(join(evidence,'native-stream-'+job.id+'.json'),JSON.stringify(stream,null,2)+'\n');
   await store.boss.complete('eve.occurrence',job.id);
   const choices=stream.find(event=>event.type==='data.emitted'&&event.data.kind==='choices')?.data.value;
   const match=stream.find(event=>event.type==='data.emitted'&&event.data.kind==='guidance-match')?.data.value;
   return {context:captured,choices,match};
  }finally{await store.close();}
 }
 const phoneControl=input=>call('default_probe_controls',input,'linq');
 if(process.env.TASK_CHECK_SLICE==='routing'){
  const {checkRouting}=await import(join(source,'tests/notification-routing.mjs'));
  await checkRouting({preferences,initialGuidance,init,control,daily,call,probeOccurrence,
   events,url,auth,start,stop});
 }else if(automatic){
  const {automaticWakeUp}=await import('./automatic-wake-up.mjs');
  await automaticWakeUp({
   startup,phone,otherPassword,events,control,phoneControl,daily,other:input=>call('default_probe_controls',input,true),
   async disconnect(){
    await stop();
    select({remove:['linq']});
    const result=operate('build');
    writeFileSync(join(evidence,'rebuild.log'),result.stdout+result.stderr);
    return await start();
   },
  });
 }else if(upgradeFrom){
  const first=await init();
  const name=first.schedule.name;
  const expression={type:'cron',cron:'0 * * * *',timezone:'America/Chicago'};
  await control({action:'update',name,expression});
  const paused=await control({action:'disable',name});
  assert.equal(paused.scheduleId,first.schedule.scheduleId);
  const create={action:'create',name:'daily-wake-up',expression,payload:{task:'Reassess my saved search.'}};
  const recurring=await phoneControl(create);
  const single=await phoneControl({...create,expression:{type:'delay',minutes:120}});
  const separate=await call('default_probe_controls',create,true);
  assert.deepEqual((await control({action:'list'})).data,[paused]);
  assert.equal((await phoneControl({action:'list'})).data.length,2);
  assert.equal((await phoneControl({action:'invoke',name:recurring.name})).accepted,true);
  await stop();
  project=current;
  await start();
  const restored=await init();
  assert.deepEqual(restored.schedule,paused);
  assert.equal(restored.nextRun,null);
  const shared=(await control({action:'list'})).data;
  assert.equal(shared.length,3);
  assert.deepEqual((await phoneControl({action:'list'})).data,shared);
  for(const row of [paused,recurring,single])assert.deepEqual(await control({action:'get',name:row.name}),row);
  assert.deepEqual((await call('default_probe_controls',{action:'list'},true)).data,[separate]);
  await probeOccurrence(recurring.name,'dynamic',true,true);
  assert.equal(captured.session.caller.principalId,phone.principalId);
  assert.deepEqual((await daily(single.name)).task,{...create.payload,notification:{mode:'dynamic'}});
  assert.equal((await control({action:'disable',name:recurring.name})).state,'inactive');
  await stop();
  await start();
  assert.deepEqual((await init()).schedule,paused);
  assert.equal((await phoneControl({action:'get',name:recurring.name})).state,'inactive');
  assert.equal((await control({action:'list'})).data.length,3);
  events.push({stage:'upgrade-passed',paused,recurring,single});
 }else if(authoredSlice){
  const fixed=await daily('fixed-search');
  assert.equal(fixed.kind,'authored');assert.equal(fixed.status,'authored');
  assert.equal(fixed.schedule.name,'fixed-search');
  assert.equal(fixed.schedule.cron,'17 9 * * 1');
  assert.equal(fixed.schedule.hasRun,true);
  assert.equal('authored' in fixed,false);
  assert.equal((await call('daily_wake_up',{operation:'get',kind:'task',name:'fixed-search'})).status,'unverified');
  const edited=authoredDefinition.replace("notification:{mode:'dynamic'}",'').replace('17 9 * * 1','18 9 * * 1');
  writeFileSync(authoredPath,edited);
  const current=await call('daily_wake_up',{operation:'get',kind:'authored',name:'fixed-search'});
  assert.equal('authored' in current,false);
  assert.deepEqual(current.schedule,fixed.schedule);
  assert.ok(readFileSync(authoredPath,'utf8').includes('18 9 * * 1'));
  unlinkSync(authoredPath);
  const missing=await daily('fixed-search');
  assert.equal(missing.status,'authored');assert.deepEqual(missing.schedule,fixed.schedule);assert.equal('authored' in missing,false);
  assert.equal((await daily('not-registered')).status,'unverified');
  const saved=await control({action:'create',name:'fixed-search',expression:{type:'cron',cron:'0 12 * * *',timezone:'UTC'},payload:{task:'Reassess the saved search.'}});
  assert.equal((await daily(saved.name)).task.notification.mode,'dynamic');
  assert.equal((await call('daily_wake_up',{operation:'get',kind:'authored',name:'fixed-search'})).status,'authored');
  events.push({stage:'authored-inspection-passed',nativeName:fixed.name,sourcePath:authoredPath,compiledCron:current.schedule.cron,currentSourceCron:'18 9 * * 1',noModelOrScheduleInvocation:true});
 }else{

 const absent=await daily('uninitialized-owned-probe');assert.equal(absent.task,null);assert.equal((await control({action:'list'})).data.length,0);
 for(const other of [false,true]){
  const attempt=await rawCall('daily_wake_up',{operation:'initialize'},other);
  assert.equal(attempt.outcome,'completed');assert.equal(attempt.output.status,'unverified');assert.match(attempt.output.reason,/Only authenticated startup/);
 }
 assert.equal((await call('daily_wake_up',{operation:'heartbeat'})).status,'unverified');
 assert.equal((await control({action:'list'})).data.length,0);
 const [first,second]=await Promise.all([init(),init()]);assert.equal(first.status,'active');assert.equal(first.schedule.expression.cron,'0 */4 * * *');assert.equal(first.schedule.expression.timezone,config.scheduling.timezone);assert.equal(second.schedule.scheduleId,first.schedule.scheduleId);assert.equal(first.task.notification.mode,'dynamic');
 const next=new Date(first.nextRun);const observed=new Date(first.observedAt);
 assert.ok(next>observed);
 const localClock=timeZone=>new Intl.DateTimeFormat('en-US',{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const slots=['00:00:00','04:00:00','08:00:00','12:00:00','16:00:00','20:00:00'];
 assert.ok(slots.includes(localClock(config.scheduling.timezone).format(next)));
 events.push({stage:'four-hour-preview',observedAt:first.observedAt,nextRun:first.nextRun,timezone:config.scheduling.timezone,delayMinutes:(next-observed)/60000});
 // One local identity, a real second caller, then the same local record again.
 const before=await daily(first.schedule.name);
 const hidden=await call('daily_wake_up',{operation:'get',name:first.schedule.name},true);
 const after=await daily(first.schedule.name);
 assert.deepEqual(before.schedule,first.schedule);assert.deepEqual(after.schedule,before.schedule);
 events.push({stage:'scope-check',scheduleId:first.schedule.scheduleId,before:before.status,other:hidden.status,after:after.status,unknown:absent.status});
 for(const miss of [hidden,absent]){
  assert.equal(miss.status,'unverified');assert.equal(miss.schedule,null);assert.equal(miss.task,null);assert.equal(miss.nextRun,null);
 }
 const target={name:first.schedule.name};
 const inspectHeartbeat=(other=false)=>call('daily_wake_up',{operation:'heartbeat'},other);
 assert.equal((await inspectHeartbeat(true)).status,'unverified');
 if(phone){
  assert.equal((await call('daily_wake_up',{operation:'initialize'},'linq')).status,'unverified');
  assert.deepEqual((await phoneControl({action:'list'})).data,[first.schedule]);
  assert.deepEqual(await phoneControl({action:'get',...target}),first.schedule);
  assert.deepEqual((await inspectHeartbeat('linq')).schedule,first.schedule);
  const read=await call('daily_wake_up',{operation:'get',...target},'linq');
  assert.deepEqual(read.schedule,first.schedule);
  assert.deepEqual(read.task,first.task);
 }
 const scoped=await inspectHeartbeat();
 assert.equal('ownerScope' in scoped,false);
 assert.deepEqual(scoped.schedule,first.schedule);assert.equal(scoped.task,null);
 assert.deepEqual(await control({action:'get',...target}),first.schedule);
 assert.equal(await call('default_probe_controls',{action:'get',...target},true),null);
 assert.deepEqual((await call('default_probe_controls',{action:'list'},true)).data,[]);
 const [third,fourth]=await Promise.all([init(),init()]);assert.equal(third.schedule.scheduleId,first.schedule.scheduleId);assert.equal(fourth.schedule.scheduleId,first.schedule.scheduleId);
 assert.equal((await control({action:'list'})).data.length,1);
 async function recurrence(){
  const {createStorage,queue}=await import(join(source,'scheduling/runtime.mjs'));
  const store=createStorage(env.JOBBER_SCHEDULER_DATABASE_URL,{applicationName:'heartbeat-read',schedule:false,supervise:false,migrate:false});
  try{
   await store.boss.start();
   const stored=await store.boss.getSchedule(queue,first.schedule.scheduleId);
   events.push({stage:'recurrence',scheduleId:first.schedule.scheduleId,cron:stored?.cron??null,tz:stored?.timezone??null});
   return stored;
  }finally{await store.close();}
 }
 const originalClock=await recurrence();
 assert.equal(originalClock.cron,first.schedule.expression.cron);
 assert.equal(originalClock.timezone,first.schedule.expression.timezone);
 const {PgBoss}=await import('pg-boss');
 const preview=new PgBoss({});
 assert.equal(preview.previewSchedule(originalClock.cron,{from:observed,tz:originalClock.timezone,count:1})[0].toISOString(),first.nextRun);
 for(const [from,elapsedHours] of [['2026-03-08T04:59:00Z',3],['2026-11-01T03:59:00Z',5]]){
  const tz='America/New_York';
  const times=preview.previewSchedule(originalClock.cron,{from:new Date(from),tz,count:6});
  assert.deepEqual(times.map(localClock(tz).format),slots);
  assert.equal((times[1]-times[0])/3600000,elapsedHours);
  events.push({stage:'dst-preview',tz,times,elapsedHours});
 }
 const otherControl=input=>call('default_probe_controls',input,true);
 assert.match((await otherControl({action:'disable',...target})).rejected,/not found/);
 assert.equal(await otherControl({action:'delete',...target}),false);
 assert.match((await otherControl({action:'invoke',...target})).rejected,/not found/);
 assert.match((await otherControl({action:'update',...target,payload:{task:first.task.task}})).rejected,/not found/);
 assert.deepEqual((await inspectHeartbeat()).schedule,first.schedule);
 const {Client}=(await import(join(source,'node_modules/pg/lib/index.js'))).default;
 const inspect=new Client({connectionString:env.JOBBER_SCHEDULER_DATABASE_URL});await inspect.connect();
 try{const {rows:[row]}=await inspect.query('SELECT application,collection,namespace,payload FROM jobber_schedule.schedule_definitions WHERE id=$1',[first.schedule.scheduleId]);
 const prompt=row.payload.envelope.payload.task;
 const expected=readFileSync(join(source,'agent/prompts/daily-wake-up.md'),'utf8');assert.equal(prompt,expected);
 events.push({stage:'retained-payload',application:row.application,collection:row.collection,namespace:row.namespace,principal:row.payload.envelope.principal,promptBytes:Buffer.byteLength(prompt),promptSha256:createHash('sha256').update(prompt).digest('hex')});}
 finally{await inspect.end();}
 if(process.env.TASK_CHECK_SESSION==='1')await probeOccurrence(first.schedule.name,'dynamic');
 const dynamicInput={action:'create',name:'preference-required',expression:{type:'cron',cron:'0 12 * * *',timezone:'UTC'},payload:{task:'Reassess the saved search.'}};
 for(const state of ['empty','absent']){
  if(state==='empty')writeFileSync(preferences,'  \n');else unlinkSync(preferences);
  assert.equal((await init()).schedule.scheduleId,first.schedule.scheduleId);
  const rejected=await rawCall('default_probe_controls',dynamicInput);
  assert.match(rejected.output.rejected,/No notification preferences are set/);
  const rejectedEdit=await rawCall('default_probe_controls',{action:'update',name:first.schedule.name,payload:{task:first.task.task,notification:{mode:'dynamic'}}});
  assert.match(rejectedEdit.output.rejected,/No notification preferences are set/);
  assert.equal(existsSync(preferences),state==='empty');
  if(captured)assert.equal((await call('routing_policy_probe',{context:captured})).blocker.code,'missing_preferences');
 }
 writeFileSync(preferences,'For this controlled check, use an established destination according to urgency.\n');
 if(captured)assert.equal((await call('routing_policy_probe',{context:captured})).blocker.code,'destination_selection_required');
 const retried=await control(dynamicInput);assert.equal((await daily(retried.name)).task.notification.mode,'dynamic');
 await control({action:'delete',name:retried.name});
 if(config.notifications.destination){
  const listed=await call('list_notification_destinations');const ref=listed.destinations[0].destination_ref;
  await (phone?phoneControl:control)({action:'update',...target,payload:{task:first.task.task,notification:{mode:'specific',destination_ref:ref}}});
  const specified=await daily(target.name);
  assert.equal(specified.schedule.scheduleId,first.schedule.scheduleId);
  assert.deepEqual(specified.task,{task:first.task.task,notification:{mode:'specific',destination_ref:ref}});
  if(phone)assert.equal((await recurrence()).data.payload.envelope.principal.principalId,phone.principalId);
  writeFileSync(preferences,'');
  if(captured){await probeOccurrence(first.schedule.name,'specific',!!phone);assert.equal((await call('routing_policy_probe',{context:captured,proposedRef:'different-unselected-reference'})).destinationRef,ref);}
  assert.deepEqual((await init()).task.notification,{mode:'specific',destination_ref:ref});
  const fixed=await control({...dynamicInput,name:'specific-without-preferences',payload:{task:'Check the retained search.',notification:{mode:'specific',destination_ref:ref}}});
  assert.equal((await daily(fixed.name)).task.notification.destination_ref,ref);
  await control({action:'delete',name:fixed.name});
 }
 const priorTiming=await recurrence();
 await control({action:'update',name:first.schedule.name,expression:{type:'cron',cron:'0 9 * * *',timezone:'America/Chicago'}});
 const savedDaily=await init();assert.equal(savedDaily.schedule.scheduleId,first.schedule.scheduleId);assert.equal(savedDaily.schedule.expression.cron,'0 9 * * *');assert.equal(savedDaily.schedule.expression.timezone,'America/Chicago');
 events.push({stage:'saved-daily-preserved',result:savedDaily});
 const beforeEdit=await recurrence();
 assert.deepEqual(beforeEdit.data.payload.envelope.principal,priorTiming.data.payload.envelope.principal);
 const editor=phone?phoneControl:control;
 const pause=await editor({action:'disable',...target});
 const inactive=await inspectHeartbeat();
 assert.deepEqual(pause,inactive.schedule);assert.equal(inactive.status,'inactive');assert.equal(inactive.nextRun,null);
 assert.equal(await recurrence(),null);
 const expression={type:'cron',cron:'30 11 * * 1-5',timezone:'America/Chicago'};
 const change=await editor({action:'update',...target,expression});
 const edited=await inspectHeartbeat();assert.deepEqual(edited.schedule,change);
 assert.equal(edited.status,'inactive');assert.equal(edited.nextRun,null);
 assert.deepEqual(edited.schedule.expression,expression);assert.equal(await recurrence(),null);
 const resume=await editor({action:'enable',...target});const resumed=await inspectHeartbeat();
 assert.deepEqual(resumed.schedule,resume);assert.equal(resumed.status,'active');
 assert.equal(resumed.schedule.scheduleId,first.schedule.scheduleId);assert.deepEqual(resumed.schedule.expression,expression);
 assert.ok(new Date(resumed.nextRun)>new Date(resumed.observedAt));
 const afterEdit=await recurrence();assert.equal(afterEdit.cron,expression.cron);
 assert.deepEqual(afterEdit.data.payload,beforeEdit.data.payload);
 events.push({stage:'controls-verified',pause,change,resume,nextRun:resumed.nextRun,payloadAndCreatorPreserved:true});
 await control({action:'disable',...target});const paused=await init();assert.equal(paused.status,'inactive');assert.equal(paused.schedule.expression.cron,'30 11 * * 1-5');
 const status=await daily(first.schedule.name);assert.deepEqual(status.schedule,paused.schedule);assert.equal(status.nextRun,null);
 await stop();
 run(join(project,'scripts/jobber.mjs'),['setup']);
 await start();const restarted=await init();assert.deepEqual(restarted.schedule,paused.schedule);
 assert.deepEqual((await inspectHeartbeat()).schedule,paused.schedule);assert.equal(await recurrence(),null);events.push({stage:'paused-after-restart',result:restarted});
 if(admissions.length){
  const {Client}=await import(join(source,'node_modules/eve/dist/src/client/index.js'));
  const c=new Client({baseUrl:url,auth:{basic:{username:'jobber-local',password}}});
  const stream=[];for await(const e of c.sessions.attach(admissions[0].sessionId).stream({follow:false}))stream.push(e);
  assert.equal(stream.find(e=>e.type==='data.emitted').data.value.channel.metadata.notification.mode,'dynamic');
  events.push({stage:'original-occurrence-after-edit-and-restart',sessionId:admissions[0].sessionId,mode:'dynamic',modelCalls:stream.filter(e=>e.type.startsWith('model.')).length});
 }
 writeFileSync(preferences,initialGuidance);
 if(phone){
  const {task}=await daily(target.name);
  const replacement={...task,task:'Recheck the saved search and report significant changes.'};
  const edited=await phoneControl({action:'update',...target,payload:replacement});
  assert.equal(edited.scheduleId,first.schedule.scheduleId);
  assert.equal(edited.state,'inactive');
  assert.deepEqual((await daily(target.name)).task,replacement);
  if(captured){
   await probeOccurrence(target.name,replacement.notification.mode,true);
   for(const key of ['principalType','authenticator','issuer','principalId','subject']){
    assert.equal(captured.session.caller[key],phone[key]);
   }
   assert.equal((await inspectHeartbeat('linq')).status,'inactive');
   assert.equal(await recurrence(),null);
  }
 }
 const [again,ordinary]=await Promise.all([init(),control({action:'create',name:'daily-wake-up',expression:{type:'cron',cron:'0 12 * * *',timezone:'America/Chicago'},payload:{task:'User-authored additional check.'}})]);assert.equal(again.schedule.scheduleId,first.schedule.scheduleId);assert.notEqual(ordinary.scheduleId,first.schedule.scheduleId);
 unlinkSync(preferences);
 assert.equal(await editor({action:'delete',...target}),true);const removed=await init();assert.equal(removed.status,'removed');assert.equal(removed.schedule,null);assert.equal((await control({action:'list'})).data.length,1);
 await stop();await start();assert.equal((await init()).status,'removed');
 const confirmed=await inspectHeartbeat(phone?'linq':false);
 assert.equal(confirmed.status,'removed');assert.equal(confirmed.removedScheduleId,first.schedule.scheduleId);
 assert.equal(await recurrence(),null);assert.deepEqual((await control({action:'list'})).data,[ordinary]);
 assert.equal(existsSync(preferences),false);
 events.push({stage:'passed',first:first.schedule,paused:paused.schedule,removed,ordinary});
 }
}catch(error){events.push({stage:'failed',name:error.name,message:error.message});throw error;}
finally{
 try{await stop();}
 finally{writeFileSync(join(evidence,'events.json'),JSON.stringify(events,null,2)+'\n',{mode:0o600});}
}
