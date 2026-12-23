import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync } from 'node:fs';

export async function call(name, args) {
  const response = await fetch(process.env.NOTIFICATION_CHECK_ENDPOINT, { method: 'POST', headers: {
    'content-type':'application/json', accept:'application/json, text/event-stream',
    authorization:'Basic '+Buffer.from('notification-check:'+process.env.NOTIFICATION_CHECK_PASSWORD).toString('base64'),
    'mcp-protocol-version':'2025-11-25',
  }, body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}) });
  assert.equal(response.status,200);
  const body=await response.text();
  const result=JSON.parse(body.split('\n').filter(x=>x.startsWith('data: ')).map(x=>x.slice(6)).join('\n') || body).result;
  assert.notEqual(result.isError,true,JSON.stringify(result));
  return result.structuredContent ?? JSON.parse(result.content.find(x=>x.type==='text').text);
}

test('public notification tool publishes an original without inventing host acceptance', async () => {
  const blocked=await call('notify_user',{message:'This authored Events update has an unestablished destination.',findings:[],destination_ref:'unestablished-user-selection'});
  assert.equal(blocked.delivery,'blocked'); assert.equal(blocked.publication,undefined);
  const original=await call('notify_user',{message:'Jobber Events check: retain this authored original and its time.',findings:[]});
  assert.equal(original.custody,'persisted');
  assert.equal(original.delivery,'published');
  assert.equal(original.queue_job_id,null);
  assert.deepEqual(original.host_evidence,[]);
  assert.ok(original.publication.storeId);
  assert.match(original.publication.position,/^[1-9][0-9]*$/);
  assert.deepEqual(await call('get_notification',{notification_id:original.id}),original);
  writeFileSync(process.env.EVENTS_CHECK_RESULT,JSON.stringify({original},null,2)+'\n');
});

test('real modern SDK stdio client bootstraps and replays complete original events', async () => {
  const {Client}=await import('@modelcontextprotocol/client');
  const {StdioClientTransport}=await import('@modelcontextprotocol/client/stdio');
  const {z}=await import('zod/v4');
  const {fileURLToPath}=await import('node:url');
  const {readFileSync}=await import('node:fs');
  const received=[],children=[],stderr=[];let pair;
  const wait=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw new Error('Native Events observation did not arrive in the diagnostic interval.');};
  async function connect(cursor, maxAgeMs, stream) {
    const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./stdio.mjs',import.meta.url)),...(stream?[stream.target.destination_ref]:[])],env:process.env,stderr:'pipe'});
    transport.stderr.on('data',chunk=>stderr.push(chunk.toString()));
    const client=new Client({name:'jobber-events-native-check',version:'1'},{versionNegotiation:{mode:{pin:'2026-07-28'}}});
    for(const kind of ['active','event','heartbeat','error','terminated'])client.setNotificationHandler('notifications/events/'+kind,{params:z.looseObject({})},params=>(stream?.inbox ?? received).push({kind,params}));
    try {await client.connect(transport);
    children.push(transport.pid);
    assert.ok(client.getServerCapabilities().extensions['io.modelcontextprotocol/events']);
    const catalog=await client.request({method:'events/list',params:{}},z.looseObject({events:z.array(z.looseObject({}))}));
    assert.deepEqual(catalog.events.map(x=>[x.name,x.delivery]),[['jobber.notification',['push']]]);
    const abort=new AbortController();
    const completion=client.request({method:'events/stream',params:{name:'jobber.notification',arguments:{},cursor,heartbeatMs:100,...(maxAgeMs===undefined?{}:{maxAgeMs})}},z.looseObject({}),{signal:abort.signal})
      .then(result=>({result}),error=>({error:{name:error.name,message:error.message}}));
    return {client,completion,close:async()=>{abort.abort(new Error('Native check subscription complete'));await completion;await client.close();}};
    }catch(error){await client.close();throw error;}
  }
  const record=JSON.parse(readFileSync(process.env.EVENTS_CHECK_RESULT,'utf8'));
  try{
    pair=await connect(null);
    await wait(()=>received.some(x=>x.kind==='active'));
    const active=received.find(x=>x.kind==='active');
    assert.equal(active.params.truncated,false);
    // Real client cursor custody, persisted before notification production.
    writeFileSync(process.env.EVENTS_CHECK_RESULT+'.cursor',active.params.cursor);
    const original=await call('notify_user',{message:'Jobber native Events replay: keep this original exactly.',findings:[]});
    await wait(()=>received.some(x=>x.kind==='event'));
    const first=received.find(x=>x.kind==='event').params;
    assert.equal(first.eventId,original.id);assert.equal(first.timestamp,original.created_at);
    assert.equal(first.data.message,original.message);
    assert.equal(first._meta['io.modelcontextprotocol/subscriptionId'],active.params._meta['io.modelcontextprotocol/subscriptionId']);
    assert.ok(!received.some(x=>x.kind==='event'&&x.params.eventId===record.original.id),'null bootstrap must not replay existing history');
    await pair.close();pair=undefined;
    const before=received.length;
    pair=await connect(readFileSync(process.env.EVENTS_CHECK_RESULT+'.cursor','utf8'));
    await wait(()=>received.slice(before).some(x=>x.kind==='event'));
    const replay=received.slice(before).find(x=>x.kind==='event').params;
    assert.equal(replay.eventId,first.eventId);assert.deepEqual(replay.data,first.data);assert.equal(replay.timestamp,first.timestamp);assert.equal(replay.cursor,first.cursor);
    await wait(()=>received.slice(before).some(x=>x.kind==='heartbeat'));
    const saved=await call('get_notification',{notification_id:original.id});
    assert.equal(saved.delivery,'published');assert.deepEqual(saved.host_evidence,[]);
    assert.equal(saved.stream_evidence.length,2);
    assert.ok(saved.stream_evidence.every(x=>x.write_resolved_at));
    await pair.close();pair=undefined;
    const boundedStart=received.length;
    pair=await connect(readFileSync(process.env.EVENTS_CHECK_RESULT+'.cursor','utf8'),0);
    await wait(()=>received.slice(boundedStart).some(x=>x.kind==='heartbeat'));
    assert.equal(received.slice(boundedStart).find(x=>x.kind==='active').params.truncated,true);
    assert.equal(received.slice(boundedStart).filter(x=>x.kind==='event').length,0);
    const live=await call('notify_user',{message:'New original after an explicitly bounded history replay.',findings:[]});
    await wait(()=>received.slice(boundedStart).some(x=>x.kind==='event'));
    assert.equal(received.slice(boundedStart).find(x=>x.kind==='event').params.eventId,live.id);
    await pair.close();pair=undefined;
    // With two scoped receivers, prove isolation using a positive delivery
    // and replay on each side. A quiet subscription alone proves nothing.
    const choices = (await call('list_notification_destinations', {})).destinations;
    const primary = choices.find(row => row.destination_ref === original.destination_ref);
    const peer = choices.find(row => row.kind === 'mcp-events' && row.connection_id !== primary.connection_id &&
      row.conversation_ref === primary.conversation_ref);
    if (peer) {
      const streams = [primary, peer].map(target => ({ target, inbox: [] }));
      const events = stream => stream.inbox.filter(x => x.kind === 'event').map(x => x.params);
      const close = async () => {
        for (const stream of streams) {
          await stream.session?.close();
          stream.session = undefined;
        }
      };
      try {
        for (const stream of streams) {
          stream.session = await connect(null, undefined, stream);
          await wait(() => stream.inbox.some(x => x.kind === 'active'));
          stream.cursorPath = process.env.EVENTS_CHECK_RESULT + '.' + stream.target.destination_ref.slice(12);
          writeFileSync(stream.cursorPath, stream.inbox.find(x => x.kind === 'active').params.cursor);
        }
        for (const stream of streams) {
          const destination_ref = stream.target.destination_ref;
          stream.original = await call('notify_user', { destination_ref, message: 'Keep this update in its selected subscription.', findings: [] });
          assert.equal(stream.original.destination_ref, destination_ref);
        }
        for (const stream of streams) {
          await wait(() => events(stream).length);
          assert.equal(events(stream)[0].eventId, stream.original.id);
        }
        await close();
        for (const stream of streams) {
          const cursor = readFileSync(stream.cursorPath, 'utf8');
          stream.session = await connect(cursor, undefined, stream);
          await wait(() => events(stream).length >= 2);
          const start = stream.inbox.length;
          await wait(() => stream.inbox.slice(start).some(x => x.kind === 'heartbeat'));
          const [first, replay] = events(stream);
          assert.deepEqual(events(stream).map(x => x.eventId), [stream.original.id, stream.original.id]);
          assert.deepEqual(replay.data, first.data);
          assert.equal(replay.timestamp, first.timestamp);
          assert.equal(replay.cursor, first.cursor);
          await close();
        }
        streams[1].session = await connect(readFileSync(streams[0].cursorPath, 'utf8'), undefined, streams[1]);
        const { error } = await streams[1].session.completion;
        assert.match(error.message, /another store, destination/);
        await close();
        record.scoped = streams;
      } finally { await close(); }
    }
    for(const pid of children)assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
    record.protocol={original,received,children,stderr,usage:process.resourceUsage()};
    writeFileSync(process.env.EVENTS_CHECK_RESULT,JSON.stringify(record,null,2)+'\n');
  }finally{if(pair)await pair.close();writeFileSync(process.env.EVENTS_CHECK_RESULT+'.stderr',stderr.join(''));}
});

test('real concurrent publications wait for the transaction-owned position and survive retry',async()=>{
  const {createStorage}=await import('../../scheduling/runtime.mjs');
  const {readFileSync}=await import('node:fs');
  const store=createStorage(process.env.JOBBER_SCHEDULER_DATABASE_URL,{applicationName:'jobber-events-order-check',schedule:false,supervise:false,migrate:false});
  const destination=JSON.parse(process.env.JOBBER_NOTIFICATIONS_CONFIG).destination;
  let blocker,held=false,runs;
  const record=JSON.parse(readFileSync(process.env.EVENTS_CHECK_RESULT,'utf8'));
  try{
    const before=await store.notifications.events.head();
    blocker=await store.pool.connect();await blocker.query('BEGIN');held=true;
    await blocker.query('SELECT * FROM jobber_notification.publication_head FOR UPDATE');
    runs=Promise.allSettled([
      call('notify_user',{message:'Concurrent authored Events original one.',findings:[]}),
      call('notify_user',{message:'Concurrent authored Events original two.',findings:[]}),
    ]);
    let waiting;
    for(let i=0;i<200;i++){
      waiting=(await store.pool.query(`SELECT pid,wait_event_type,wait_event FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE jobber_notification.publication_head%'`)).rows;
      if(waiting.length===2)break;
      await new Promise(r=>setTimeout(r,20));
    }
    assert.equal(waiting.length,2,'both real public tool transactions must reach the locked publication counter');
    assert.deepEqual(await store.notifications.events.head(),before);
    await blocker.query('ROLLBACK');held=false;
    const results=await runs;
    for(const result of results)assert.equal(result.status,'fulfilled',result.reason?.message);
    const originals=results.map(x=>x.value).sort((a,b)=>BigInt(a.publication.position)<BigInt(b.publication.position)?-1:1);
    assert.equal(BigInt(originals[0].publication.position),BigInt(before.position)+1n);
    assert.equal(BigInt(originals[1].publication.position),BigInt(before.position)+2n);
    const after=await store.notifications.events.head();
    const page=await store.notifications.events.page(destination,before.position,after.position);
    assert.deepEqual(page.map(x=>x.id),originals.map(x=>x.id));
    // Reuse actual Eve origin, not fabricated session/turn records, for same-intent recovery.
    const same=await store.notifications.persist({...originals[0],destination});
    assert.equal(same.id,originals[0].id);assert.deepEqual(same.publication,originals[0].publication);
    assert.deepEqual(await store.notifications.events.head(),after);
    await blocker.query('BEGIN');held=true;
    await blocker.query('UPDATE jobber_notification.publication_head SET position=position+1');
    assert.deepEqual(await store.notifications.events.head(),after);
    await blocker.query('ROLLBACK');held=false;
    assert.deepEqual(await store.notifications.events.head(),after);
    const later=await call('notify_user',{message:'Publication after the captured heartbeat boundary.',findings:[]});
    assert.equal((await store.notifications.events.page(destination,after.position,after.position)).length,0);
    assert.deepEqual((await store.notifications.events.page(destination,after.position,(await store.notifications.events.head()).position)).map(x=>x.id),[later.id]);
    record.ordering={before,waiting,originals,after,later,queryPlan:(await store.pool.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
      SELECT o.id FROM jobber_notification.publications p JOIN jobber_notification.originals o ON o.id=p.notification_id
      WHERE p.destination_id=$1 AND p.position>$2 AND p.position<=$3 ORDER BY p.position LIMIT 50`,[destination.destinationId,before.position,after.position])).rows};
    writeFileSync(process.env.EVENTS_CHECK_RESULT,JSON.stringify(record,null,2)+'\n');
  }finally{
    if(held)await blocker.query('ROLLBACK');
    if(runs)await runs;
    if(blocker)blocker.release();
    await store.close();
  }
});
