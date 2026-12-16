import { defineTool } from 'eve/tools';
import { schedules } from 'eve/schedules';
import { z } from 'zod';
import checks from '../schedules/checks';
export default defineTool({
  description:'Create a code-only qualification schedule through Eve public management.',
  inputSchema:z.object({cron:z.string(),task:z.string(),fault:z.enum(['transient','terminal','event-error','invalid-delivery','creator-revoked','lookup-transient'])}),
  async execute({cron,task,fault}) {
    const client=await schedules(checks);
    const created=await client.create({name:fault,expression:{type:'cron',cron,timezone:'UTC'},payload:{task,fault}});
    return {created,readback:await client.get(created.name)};
  },
});
