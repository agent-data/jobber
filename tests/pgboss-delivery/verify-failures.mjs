import assert from 'node:assert/strict';

// Assertions at the public delivery/event and native persisted-job boundaries.
// The runner supplies actual captured events/rows; no synthetic provider state.
export function verifyFailures({rows,observed,savedDefinitions}) {
  const cases=['invalid-delivery','creator-revoked','lookup-transient'];
  const attempts=observed.filter(e=>e.type==='consumer.attempt');
  assert.equal(rows.length,6,'two native occurrences per public-created definition');
  const segments=observed.flatMap((e,i)=>e.type==='consumer.attempt'?[i]:[]).map((start,index,starts)=>observed.slice(start,starts[index+1]??observed.length));
  for(const fault of cases){
    const jobs=rows.filter(j=>j.data.payload.envelope.payload.fault===fault).sort((a,b)=>new Date(a.createdOn)-new Date(b.createdOn));
    assert.equal(jobs.length,2,'two real jobs for '+fault);
    assert.notEqual(jobs[0].id,jobs[1].id,'later recurrence has its own identity');
    const saved=savedDefinitions.find(d=>d.data.payload.envelope.payload.fault===fault);
    assert.ok(saved,'real saved definition for '+fault);
    for(const [index,job] of jobs.entries()){
      assert.equal(job.state,'completed','native acknowledgment, not completed agent work');
      assert.equal(job.retryLimit,2,'unchanged native default');
      assert.equal(job.retryCount,fault==='lookup-transient'&&index===0?1:0);
      assert.deepEqual(job.data,saved.data,'persisted framework payload remains unchanged');
      const ownAttempts=attempts.filter(e=>e.value.occurrence.executionId===job.id);
      assert.deepEqual(ownAttempts.map(e=>e.value.retryCount),fault==='lookup-transient'&&index===0?[0,1]:[0]);
      for(const attempt of ownAttempts){
        assert.equal(attempt.value.finalAttempt,false,'no last-attempt classification is needed');
        assert.equal(attempt.value.occurrence.scheduledAt,new Date(job.createdOn).toISOString());
      }
      const calls=observed.filter(e=>e.type==='schedule.run'&&e.value.occurrence.executionId===job.id);
      assert.equal(calls.length,fault==='lookup-transient'?1:0,'permanent rejection performs no callback work');
      const failures=observed.filter(e=>e.type==='occurrence.failed'&&e.value.executionId===job.id);
      assert.equal(failures.length,fault==='lookup-transient'?0:1);
      if(failures.length){
        const expected=fault==='invalid-delivery'?'Schedule delivery does not match this agent.':'Scheduled execution is no longer authorized: "auth" returned null for the schedule creator.';
        assert.equal(failures[0].value.reason,expected);
        assert.ok(Date.parse(failures[0].at)<=new Date(job.completedOn).getTime(),'awaited failure event precedes native completed acknowledgment');
      }
    }
  }
  assert.equal(attempts.length,7,'two permanent rejections each recur; lookup retries once');
  for(const segment of segments){
    const attempt=segment[0].value;
    const fault=attempt.payload.envelope.payload.fault;
    const has=type=>segment.some(e=>e.type===type);
    const index=type=>{const found=segment.findIndex(e=>e.type===type);assert.notEqual(found,-1,type+' for '+fault);return found;};
    assert.ok(index('route.verified')>0);
    const verified=segment[index('route.verified')].value;
    if(fault==='invalid-delivery'){
      assert.equal(verified.valid,false);
      assert.equal(verified.receivedNamespace,'authored-invalid-namespace');
      assert.notEqual(verified.persistedNamespace,verified.receivedNamespace);
      assert.equal(has('schedule.auth'),false,'real native verification precedes creator lookup');
    } else {
      assert.equal(verified.valid,true,'transport and saved delivery valid for creator path');
      assert.ok(index('route.verified')<index('schedule.auth'));
    }
    if(fault!=='lookup-transient'){
      if(fault==='creator-revoked')assert.equal(segment[index('schedule.auth.resolved')].value.access.active,false);
      assert.equal(has('schedule.run'),false);assert.equal(has('schedule.awaited'),false);assert.equal(has('occurrence.dispatched'),false);
      assert.ok(index('occurrence.failure.started')<index('occurrence.failure.awaited'));
      assert.ok(index('occurrence.failure.awaited')<index('occurrence.failed'));
      assert.ok(index('occurrence.failed')<index('route.result'));
      assert.equal(segment[index('route.result')].value.status,'rejected');
      assert.ok(index('route.result')<index('consumer.returned'));
      assert.equal(has('consumer.delivery.failed'),false,'permanent rejection is acknowledged without retry');
    } else if(has('schedule.auth.lookup-error')) {
      assert.equal(segment[index('schedule.auth.lookup-error')].value.code,'EACCES','real owned storage read failed');
      assert.ok(index('schedule.auth.lookup-error')<index('route.error'));
      assert.equal(segment[index('consumer.delivery.failed')].value.status,500);
      for(const type of ['schedule.run','schedule.awaited','occurrence.failed','occurrence.dispatched','consumer.returned'])assert.equal(has(type),false,type+' absent on transient lookup error');
    } else {
      assert.equal(segment[index('schedule.auth.resolved')].value.access.active,true);
      assert.equal(segment[index('schedule.run')].value.auth.principalId,'schedule-probe');
      assert.equal(segment[index('schedule.returned')].value.pending,true);
      assert.ok(index('schedule.returned')<index('schedule.awaited'));
      assert.ok(index('schedule.awaited')<index('occurrence.dispatched'));
      assert.deepEqual(segment[index('occurrence.dispatched')].value.sessionIds,[]);
      assert.equal(segment[index('route.result')].value.status,'dispatched');
      assert.ok(index('occurrence.dispatched')<index('consumer.returned'));
      assert.equal(has('occurrence.failed'),false);
    }
  }
  const lookupErrors=observed.filter(e=>e.type==='schedule.auth.lookup-error');
  assert.equal(lookupErrors.length,1);
  assert.equal(observed.filter(e=>e.type==='access.restored').length,1);
  assert.ok(observed.findIndex(e=>e.type==='schedule.auth.lookup-error')<observed.findIndex(e=>e.type==='access.restored'));
  assert.ok(observed.some(e=>e.type==='native.observed'&&e.value.id===lookupErrors[0].value.executionId&&e.value.state==='retry'),'native same-ID retry state actually observed');
  assert.equal(observed.filter(e=>e.type==='consumer.delivery.failed').length,1);
  assert.equal(observed.filter(e=>e.type==='schedule.run').length,2);
}
