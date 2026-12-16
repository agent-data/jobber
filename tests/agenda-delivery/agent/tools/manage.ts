import { defineTool } from 'eve/tools';
import { schedules } from 'eve/schedules';
import { z } from 'zod';
import checks from '../schedules/checks';
export default defineTool({
  description:'Create a code-only qualification schedule through Eve public management.',
  inputSchema:z.object({at:z.string(),task:z.string()}),
  async execute({at,task}) {
    const client=await schedules(checks);
    const created=await client.create({name:'restart-delivery',expression:{type:'single',at,timezone:'UTC'},payload:{task}});
    return {created,readback:await client.get(created.name)};
  },
});
