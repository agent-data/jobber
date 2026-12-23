import assert from 'node:assert/strict';
import { writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'eve/client';

// The isolated host has a real database, no worker and a before-model
// cancellation hook. See scheduling/NOTIFICATION-POLICY.md for the limits.
export async function checkRouting({ preferences, initialGuidance, init, control, daily, call,
    probeOccurrence, context, events, url, auth, start, stop }) {
  for(const state of ['blank','missing']){
   if(state==='blank')writeFileSync(preferences,'  \n');else unlinkSync(preferences);
   const blocked=await init();
   assert.equal(blocked.status,'unverified');
   assert.equal(blocked.code,'missing_preferences');
   assert.ok(blocked.reason.includes(preferences));
   assert.equal(blocked.schedule,null);
   assert.equal(blocked.nextRun,null);
   assert.deepEqual((await control({action:'list'})).data,[]);
   assert.equal(existsSync(preferences),state==='blank');
  }
  writeFileSync(preferences,initialGuidance);
  const first=await init();
  assert.equal(first.status,'active');
  assert.equal((await init()).schedule.scheduleId,first.schedule.scheduleId);

  // A real terminal session carries the authenticated conversation. A
  // tools-only call with the same password has no return address.
  const open=async()=>{
    const response=await fetch(url+'/eve/v1/terminal/session',{
   method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:'{}',
    });
    assert.equal(response.status,200);
    return (await response.json()).id;
  };
  const id=await open();
  const owner=new Client({baseUrl:url,headers:{authorization:auth,'x-jobber-terminal':'interactive'}});
  const session=owner.sessions.attach(id);
  const turn=await session.send('Reassess my saved search weekly and send the result here.');
  await turn.result({signal:AbortSignal.timeout(15000)});
  const {events:stream}=await session.snapshot();
  assert.equal(stream.filter(event=>event.type.startsWith('model.')).length,0);
  const emitted=kind=>stream.find(e=>e.type==='data.emitted'&&e.data.kind===kind)?.data.value;
  events.push({stage:'interactive',id,observed:emitted('task-notification-context'),error:emitted('creation-error')});
  assert.ok(emitted('created-here'),emitted('creation-error'));
  const next=await open();
  const updated='Use the newest terminal for this search only.';
  writeFileSync(preferences,updated);
  const {destinations,guidance}=await call('list_notification_destinations');
  assert.ok(guidance?.includes(updated));
  assert.ok(!destinations.some(row=>row.current_conversation));
  assert.deepEqual(destinations.map(row=>row.conversation_ref),[next,id]);
  const ref=destinations[1].destination_ref;
  const marked=emitted('choices').destinations.filter(row=>row.current_conversation);
  assert.deepEqual(marked.map(row=>row.destination_ref),[ref]);
  const fixed=await daily(emitted('created-here'));
  assert.deepEqual(fixed.task.notification,{mode:'specific',destination_ref:ref});
  const unavailable=await control({action:'create',name:'unverified-here',expression:first.schedule.expression,
   payload:{task:fixed.task.task,notification:{mode:'here'}}});
  assert.match(unavailable.rejected,/conversation/);
  const name=emitted('created-adaptive');
  const adaptive=await daily(name);
  const origin={channel:'terminal',destination_ref:ref};
  assert.deepEqual(adaptive.origin,origin);
  assert.deepEqual(adaptive.task.notification,{mode:'dynamic'});
  await control({action:'update',name,expression:{type:'cron',cron:'0 11 * * *',timezone:'UTC'}});
  assert.deepEqual((await daily(name)).origin,origin);
  const selected=await probeOccurrence(name,'dynamic');
  assert.deepEqual(context().channel.metadata.origin,origin);
  assert.deepEqual(selected.destinations.filter(row=>row.task_origin).map(row=>row.destination_ref),[ref]);
  assert.ok(!selected.destinations.some(row=>row.current_conversation));
  assert.ok(selected.guidance.includes(updated));
  const proposedRef=destinations[0].destination_ref;
  assert.equal((await call('routing_policy_probe',{context:context(),proposedRef})).destinationRef,proposedRef);
  writeFileSync(preferences,'');
  assert.equal((await call('routing_policy_probe',{context:context(),proposedRef})).blocker.code,'missing_preferences');
  await probeOccurrence(fixed.name,'specific');
  const pinned=await call('routing_policy_probe',{context:context(),proposedRef});
  assert.equal(pinned.destinationRef,ref);
  assert.equal(pinned.requested,ref);
  assert.equal((await call('routing_policy_probe',{context:context()})).requested,ref);
  await session.end();
  let remaining;
  for(let i=0;i<40;i++){
   remaining=(await call('list_notification_destinations')).destinations;
   if(remaining.length===1)break;
   await delay(100);
  }
  assert.deepEqual(remaining.map(row=>row.conversation_ref),[next]);
  await stop();
  await start();
  assert.deepEqual((await daily(fixed.name)).task.notification,fixed.task.notification);
  await probeOccurrence(fixed.name,'specific');
  const blocked=await call('routing_policy_probe',{context:context(),proposedRef});
  assert.equal(blocked.destinationRef,ref);
  // Only this fixture runs without a worker. Use the saved target through
  // the actual public tool after the session ends. No live send is possible.
  const result=await call('notify_user',{message:'Verify the ended terminal remains unavailable.',findings:[],destination_ref:blocked.destinationRef});
  assert.equal(result.custody,'persisted');
  assert.equal(result.routing.requested_destination_ref,ref);
  assert.equal(result.routing.reason.code,'destination_unavailable');
  assert.equal(result.destination,null);
  assert.equal(result.queue_job_id,null);
  assert.deepEqual(result.attempts,[]);
  writeFileSync(preferences,updated);
  await control({action:'update',name,payload:{...adaptive.task,origin}});
  assert.equal((await daily(name)).origin,undefined);
}
