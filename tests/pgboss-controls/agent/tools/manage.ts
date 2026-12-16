import { UnsupportedScheduleExpressionError } from '../../../../scheduling/pgboss.mjs';
import { event } from '../lib/pgboss.mjs';
import { defineTool } from 'eve/tools';
import { schedules } from 'eve/schedules';
import { z } from 'zod';
import checks from '../schedules/checks';
const expression=z.discriminatedUnion('type',[
 z.object({type:z.literal('cron'),cron:z.string(),timezone:z.string().optional(),jitter:z.number().optional()}),
 z.object({type:z.literal('single'),at:z.string(),timezone:z.string().optional()}),
]);
const payload=z.object({task:z.string(),fault:z.enum(['none','auth-wait','one-shot-retry'])});
export default defineTool({
 description:'Exercise public schedule controls with code-only callbacks.',
 inputSchema:z.discriminatedUnion('action',[
  z.object({action:z.literal('create'),name:z.string(),expression,payload}),
  z.object({action:z.literal('get'),name:z.string()}),
  z.object({action:z.literal('list'),cursor:z.string().optional(),limit:z.number().optional()}),
  z.object({action:z.literal('update'),name:z.string(),expression:expression.optional(),payload:payload.optional()}),
  z.object({action:z.enum(['enable','disable','invoke','delete']),name:z.string()}),
 ]),
 async execute(input) {
  const client=await schedules(checks);
  try {
  switch(input.action){
   case 'create':return await client.create(input);
   case 'get':return await client.get(input.name);
   case 'list':return await client.list(input);
   case 'update':
    if(input.expression!==undefined)return await client.update(input.name,{expression:input.expression,payload:input.payload});
    if(input.payload!==undefined)return await client.update(input.name,{payload:input.payload});
    throw new Error('A schedule update requires expression or payload.');
   case 'invoke':await client.invoke(input.name);return {accepted:true};
   default:return await client[input.action](input.name);
  }
  } catch(error) {
   if(error instanceof UnsupportedScheduleExpressionError)event('public.client.rejected',{action:input.action,message:error.message});
   throw error;
  }
 },
});
