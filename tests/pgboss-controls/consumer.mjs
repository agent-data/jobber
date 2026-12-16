import {connection,delivery,event,required,queue} from './agent/lib/pgboss.mjs';
const boss=connection(true);await boss.start();
if(process.env.PROBE_SCHEDULER_ONLY!=='1')await boss.work(queue,{includeMetadata:true},async([job])=>{
 event('consumer.attempt',{...delivery(job),retryCount:job.retryCount,retryLimit:job.retryLimit,finalAttempt:job.retryCount>=job.retryLimit});
 const response=await fetch(required('PROBE_BASE_URL')+'/eve/v1/probe/deliver',{method:'POST',headers:{authorization:'Basic '+Buffer.from('schedule-probe:'+required('PROBE_PASSWORD')).toString('base64'),'content-type':'application/json'},body:JSON.stringify({id:job.id,...(job.data.payload.envelope.payload.fault==='invalid-delivery'?{namespace:'authored-invalid-namespace'}:{})})});
 if(!response.ok){event('consumer.delivery.failed',{id:job.id,retryCount:job.retryCount,status:response.status});throw new Error(`Eve delivery HTTP ${response.status}: ${await response.text()}`);}
 const result=await response.json();event('consumer.result',{id:job.id,retryCount:job.retryCount,...result});
 if(result.status!=='dispatched'&&result.status!=='rejected')throw new Error('Unknown Eve delivery result.');
 event('consumer.returned',{id:job.id,retryCount:job.retryCount});return result;
});
event('consumer.ready',{});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{try{await boss.stop();event('consumer.closed',{});}catch(error){console.error(error);process.exitCode=1;}});
