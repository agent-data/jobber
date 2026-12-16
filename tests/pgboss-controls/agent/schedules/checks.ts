import { setImmediate, setTimeout } from 'node:timers/promises';
import { defineDynamicSchedules } from 'eve/schedules';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { provider, event, required } from '../lib/pgboss.mjs';
const attemptedSchedules = new Set<string>();
const attemptedOccurrences = new Set<string>();
const eventErrorOccurrences = new Set<string>();
export default defineDynamicSchedules({
  id:'qualification-checks',
  description:'Code-only persisted occurrence qualification.',
  inputSchema:z.object({task:z.string(),fault:z.enum(['transient','terminal','event-error','invalid-delivery','creator-revoked','lookup-transient','none','auth-wait','one-shot-retry'])}),
  provider,
  async auth({principal,payload,occurrence}) {
    event('schedule.auth',principal);
    if (principal.principalId !== 'schedule-probe') throw new Error('Unexpected qualification principal.');
    if (process.env.PROBE_CASE === 'failures') {
      // Owned local access records exercise Eve's documented null-versus-throw contract.
      // No storage error is translated into a creator denial. See README's source citations.
      const path=join(required('PROBE_EVIDENCE'),'access',payload.fault+'.json');
      let text;
      try { text=await readFile(path,'utf8'); }
      catch(error) {
        event('schedule.auth.lookup-error',{executionId:occurrence.executionId,path,code:(error as NodeJS.ErrnoException).code,message:(error as Error).message});
        throw error;
      }
      const access=z.object({principalId:z.string(),active:z.boolean()}).parse(JSON.parse(text));
      if(access.principalId!==principal.principalId)throw new Error('Owned access record principal mismatch.');
      event('schedule.auth.resolved',{executionId:occurrence.executionId,path,access});
      if(!access.active)return null;
    }
    if(payload.fault==='auth-wait'){
      event('schedule.auth.waiting',{executionId:occurrence.executionId});
      await setTimeout(3000);
      event('schedule.auth.released',{executionId:occurrence.executionId});
    }
    return {principalType:principal.type,principalId:principal.principalId,authenticator:principal.authenticator,issuer:principal.issuer,subject:principal.subject,attributes:{qualification:'true'}};
  },
  run({payload,occurrence,auth,waitUntil}) {
    event('schedule.run',{payload,occurrence,auth});
    const failThisAttempt = (payload.fault==='one-shot-retry'&&!attemptedOccurrences.has(occurrence.executionId)) || ['terminal','event-error'].includes(payload.fault) || (payload.fault==='transient' && !attemptedSchedules.has(occurrence.scheduleId));
    attemptedSchedules.add(occurrence.scheduleId);
    attemptedOccurrences.add(occurrence.executionId);
    if(payload.fault==='event-error')eventErrorOccurrences.add(occurrence.executionId);
    let pending = true;
    // Remain pending beyond run's return; see README's completion contract.
    waitUntil(setImmediate().then(() => {
      pending = false;
      event('schedule.awaited',{executionId:occurrence.executionId});
      if (failThisAttempt) {
        event('schedule.authored-fault',{executionId:occurrence.executionId});
        throw new Error('Authored waitUntil fault for native '+payload.fault+' qualification.');
      }
    }));
    // This synchronous callback has returned before its queued microtask runs.
    queueMicrotask(() => event('schedule.returned',{executionId:occurrence.executionId,pending}));
  },
  events:{
    'occurrence.dispatched'(value) { event('occurrence.dispatched',value); },
    async 'occurrence.failed'(value) {
      event('occurrence.failure.started',value);
      await setImmediate();
      event('occurrence.failure.awaited',value);
      if(eventErrorOccurrences.has(value.executionId)){
        event('occurrence.failure.authored-fault',value);
        throw new Error('Authored occurrence.failed handler fault.');
      }
      event('occurrence.failed',value);
    },
  },
});
