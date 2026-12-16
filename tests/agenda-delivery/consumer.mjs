import { connection, delivery, event, required } from './agent/lib/agenda.mjs';
const {agenda}=connection();
agenda.define('eve.occurrence',async job=>{
  event('consumer.attempt',delivery(job));
  const response=await fetch(required('PROBE_BASE_URL')+'/eve/v1/probe/deliver',{method:'POST',headers:{authorization:'Basic '+Buffer.from('schedule-probe:'+required('PROBE_PASSWORD')).toString('base64'),'content-type':'application/json'},body:JSON.stringify({id:String(job.attrs._id)})});
  if(!response.ok)throw new Error(`Eve delivery HTTP ${response.status}: ${await response.text()}`);
  const result=await response.json();
  event('consumer.result',result);
  if(result.status!=='dispatched'&&result.status!=='rejected')throw new Error('Unknown Eve delivery result.');
});
agenda.on('fail',(error,job)=>event('consumer.failed',{id:String(job.attrs._id),message:error.message}));
agenda.on('success',job=>event('consumer.completed',{id:String(job.attrs._id)}));
await agenda.start();
event('consumer.ready',{});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{try{await agenda.drain();event('consumer.closed',{});}catch(error){console.error(error);process.exitCode=1;}});
