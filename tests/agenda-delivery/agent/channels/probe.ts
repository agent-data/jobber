import { defineChannel, GET, POST } from 'eve/channels';
import { httpBasic, routeAuth } from 'eve/channels/auth';
import { isDeepStrictEqual } from 'node:util';
import { required, event, savedJob, delivery, closeStorage } from '../lib/agenda.mjs';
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
  POST('/eve/v1/probe/close',async request=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    await closeStorage(); return Response.json({closed:true});
  }),
  POST('/eve/v1/probe/deliver',async(request,{experimental})=>{
    const auth=await routeAuth(request,authenticate); if(auth instanceof Response)return auth;
    const {id}=await request.json();
    const job=await savedJob(id);
    if(!job)return Response.json({status:'rejected',reason:'Persisted schedule no longer exists.'});
    const input=delivery(job);
    event('route.delivery',input);
    // This is the selected downstream PUBLIC addition; no Eve internals are imported.
    const result=await experimental.schedules.deliver(input,{
      providerKind:'agenda',
      async verifyDelivery(){const current=await savedJob(id);return current!==null&&isDeepStrictEqual(delivery(current),input);},
    });
    event('route.result',result);
    return Response.json(result);
  }),
]});
