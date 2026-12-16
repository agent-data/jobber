import { setImmediate } from 'node:timers/promises';
import { defineDynamicSchedules } from 'eve/schedules';
import { z } from 'zod';
import { provider, event } from '../lib/agenda.mjs';
export default defineDynamicSchedules({
  id:'qualification-checks',
  description:'Code-only persisted occurrence qualification.',
  inputSchema:z.object({task:z.string()}),
  provider,
  async auth({principal}) {
    event('schedule.auth',principal);
    if (principal.principalId !== 'schedule-probe') throw new Error('Unexpected qualification principal.');
    return {principalType:principal.type,principalId:principal.principalId,authenticator:principal.authenticator,issuer:principal.issuer,subject:principal.subject,attributes:{qualification:'true'}};
  },
  run({payload,occurrence,auth,waitUntil}) {
    event('schedule.run',{payload,occurrence,auth});
    let pending = true;
    // Remain pending beyond run's return; see README's completion contract.
    waitUntil(setImmediate().then(() => {
      pending = false;
      event('schedule.awaited',{executionId:occurrence.executionId});
    }));
    // This synchronous callback has returned before its queued microtask runs.
    queueMicrotask(() => event('schedule.returned',{executionId:occurrence.executionId,pending}));
  },
  events:{
    'occurrence.dispatched'(value) { event('occurrence.dispatched',value); },
    'occurrence.failed'(value) { event('occurrence.failed',value); },
  },
});
