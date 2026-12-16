import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod/v4';
import { writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { NotificationSchema } from '@modelcontextprotocol/sdk/types.js';

// A real SDK client and actual isolated PostgreSQL. This is not a Claude simulator.
// Original IDs/provenance come from Eve's public notify_user tool, never inserted fixtures.
test('native client receives retained originals and confirms only its received attempt', async () => {
  const uri = process.env.JOBBER_SCHEDULER_DATABASE_URL;
  const destination = JSON.parse(process.env.JOBBER_NOTIFICATIONS_CONFIG).destination;
  assert.ok(uri);
  const children = [], stderr = [], received = [];
  let pair;
  const connect = async () => {
    const clientTransport = new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL('./stdio.mjs', import.meta.url))], env: process.env, stderr: 'pipe' });
    clientTransport.stderr.on('data', chunk => stderr.push(chunk.toString()));
    const client = new Client({ name: 'jobber-native-sdk-check', version: '1' });
    client.setNotificationHandler(NotificationSchema.extend({ method: z.literal('notifications/claude/channel') }), event => { if(event.method === 'notifications/claude/channel') received.push(event); });
    await client.connect(clientTransport);
    children.push(clientTransport.pid);
    return { client, close: async () => { await client.close(); } };
  };
  const wait = async predicate => {
    for(let i=0;i<100;i++) { if(await predicate()) return; await new Promise(r=>setTimeout(r,100)); }
    throw new Error('Local protocol observation did not arrive within the diagnostic interval.');
  };
  const request = async (name, args) => {
    const response = await fetch(process.env.NOTIFICATION_CHECK_ENDPOINT, { method: 'POST', headers: {
      'content-type':'application/json', accept:'application/json, text/event-stream',
      authorization: 'Basic '+Buffer.from('notification-check:'+process.env.NOTIFICATION_CHECK_PASSWORD).toString('base64'),
      'mcp-protocol-version': '2025-11-25',
    }, body: JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}) });
    assert.equal(response.status,200);
    const body=await response.text();
    const result=JSON.parse(body.split('\n').filter(x=>x.startsWith('data: ')).map(x=>x.slice(6)).join('\n') || body).result;
    assert.notEqual(result.isError,true,JSON.stringify(result));
    return result.structuredContent ?? JSON.parse(result.content.find(x=>x.type==='text').text);
  };
  try {
    const message='Jobber local protocol check: preserve this user-authored text and its original time.';
    const blocked=await request('notify_user',{message:'This authored update has an unestablished destination.',findings:[],destination_ref:'unestablished-user-selection'});
    assert.equal(blocked.delivery,'blocked'); assert.equal(blocked.queue_job_id,null);
    const original=await request('notify_user',{message,findings:[]});
    assert.match(original.queue_name,/^jobber\.notification\.claude\./);
    pair=await connect();
    assert.deepEqual(pair.client.getServerCapabilities().experimental,{'claude/channel':{}});
    assert.deepEqual((await pair.client.listTools()).tools.map(x=>x.name),['confirm_notification']);
    await wait(()=>received.length===1);
    assert.equal(received[0].params.content,message);
    assert.equal(received[0].params.meta.notification_id,original.id);
    assert.equal(received[0].params.meta.original_time,original.created_at);
    const sent=await request('get_notification',{notification_id:original.id});
    assert.equal(sent.delivery,'uncertain');
    assert.deepEqual(sent.host_evidence,[]);
    await pair.close(); pair=undefined;
    pair=await connect();
    await wait(()=>received.length===2);
    assert.deepEqual(received[1].params,received[0].params);
    const meta=received[1].params.meta;
    const wrong=await pair.client.callTool({name:'confirm_notification',arguments:{notification_id:original.id,attempt_id:original.id}});
    assert.equal(wrong.isError,true);
    const args={notification_id:meta.notification_id,attempt_id:meta.attempt_id};
    const confirmation=await pair.client.callTool({name:'confirm_notification',arguments:args});
    assert.notEqual(confirmation.isError,true,JSON.stringify(confirmation));
    assert.equal(JSON.parse(confirmation.content[0].text).confirmation,'client_reported_processing');
    const confirmed=await request('get_notification',{notification_id:original.id});
    assert.equal(confirmed.delivery,'accepted');
    assert.equal(confirmed.host_evidence[0].client.name,'jobber-native-sdk-check');
    assert.equal(confirmed.host_evidence[0].confirmation,'client_reported_processing');
    const repeated=await pair.client.callTool({name:'confirm_notification',arguments:args});
    assert.notEqual(repeated.isError,true);
    assert.equal((await request('get_notification',{notification_id:original.id})).host_evidence.length,1);
    await pair.close(); pair=undefined;
    pair=await connect();
    await new Promise(r=>setTimeout(r,2500));
    assert.equal(received.length,2);
    await pair.close(); pair=undefined;
    for (const pid of children) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.deepEqual(await request('get_notification',{notification_id:blocked.id}),blocked);
    const events=stderr.join('').trim().split('\n').map(line=>JSON.parse(line));
    assert.equal(events.filter(x=>x.event==='notification.channel_closed').length,3);
    writeFileSync(process.env.CLAUDE_CHECK_RESULT,JSON.stringify({original,received,confirmed,events,children,usage:process.resourceUsage(),memory:process.memoryUsage(),hostQualified:false},null,2)+'\n');
  } finally { if(pair) await pair.close(); }
});
