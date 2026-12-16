import { defineChannel, GET, POST } from 'eve/channels';
import { httpBasic, routeAuth } from 'eve/channels/auth';
import { isDeepStrictEqual } from 'node:util';
import { required, event, savedJob, delivery, closeStorage, verifyDelivery, replayCapturedCreation } from '../lib/pgboss.mjs';
const authenticate=httpBasic({username:'schedule-probe',password:required('PROBE_PASSWORD')});
export default defineChannel({routes:[
  GET('/eve/v1/probe/health',async request=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    return Response.json({ready:true,pid:process.pid});
  }),
  POST('/eve/v1/probe/create',async(request,{invokeTool})=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    return Response.json(await invokeTool('manage',await request.json(),{auth}));
  }),
  POST('/eve/v1/probe/replay-captured-create',async request=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    const {operationId}=await request.json();
    return Response.json(await replayCapturedCreation(operationId));
  }),
  POST('/eve/v1/probe/close',async request=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    await closeStorage(); return Response.json({closed:true});
  }),
  POST('/eve/v1/probe/deliver',async(request,{experimental})=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    const {id,namespace}=await request.json();
    const job=await savedJob(id);
    if(!job)return Response.json({status:'rejected',reason:'Persisted schedule no longer exists.'});
    const input=delivery(job);
    // Authored malformed delivery input; the original native row stays unchanged.
    if(namespace!==undefined)input.namespace=namespace;
    event('route.delivery',input);
    // This is the selected downstream PUBLIC addition; no Eve internals are imported.
    let result;
    try { result=await experimental.schedules.deliver(input,{
      providerKind:'pg-boss',
      // Claimed native retry metadata is trusted provider state, never schedule payload.
      finalAttempt:job.retryCount>=job.retryLimit,
      async verifyDelivery(){
        const current=await savedJob(id);
        const valid=current!==null&&isDeepStrictEqual(delivery(current),input)&&await verifyDelivery(input);
        event('route.verified',{id,valid,persistedNamespace:current===null?null:delivery(current).namespace,receivedNamespace:input.namespace});
        return valid;
      },
    }); } catch(error) {
      event('route.error',{id,message:error instanceof Error?error.message:String(error)});
      throw error;
    }
    event('route.result',result);
    return Response.json(result);
  }),
]});
