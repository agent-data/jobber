import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination, sameRecipient } from '../notifications/destination.mjs';

// These are user-authored configuration inputs, not host records or receipts.
test('Claude selection preserves its explicit session and configuration owner', () => {
  const destination = { kind: 'claude', sessionId: '396cd349-e16d-45db-b2ba-c6429d8cdf47', configDirectory: '/tmp/jobber-user-claude' };
  assert.deepEqual(notificationDestination(destination), destination);
  assert.equal(sameRecipient(destination, { ...destination }), true);
  assert.equal(sameRecipient(destination, { ...destination, configDirectory: '/tmp/other-claude' }), false);
  assert.equal(sameRecipient(destination, { ...destination, sessionId: '506a5e5e-e1e2-4568-9af9-c7d08b7b5829' }), false);
});

test('preparation writes only a private session-scoped MCP file and preserves it on rerun', async () => {
  const { mkdtempSync, readFileSync, writeFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const home=mkdtempSync(join(tmpdir(),'jobber-claude-configuration-'));
  const destination={kind:'claude',sessionId:'396cd349-e16d-45db-b2ba-c6429d8cdf47',configDirectory:join(home,'claude')};
  const config=JSON.stringify({notifications:{destination}});
  writeFileSync(join(home,'config.json'),config);
  const script=fileURLToPath(new URL('../scripts/setup-claude-channel.mjs',import.meta.url));
  const run=()=>spawnSync(process.execPath,[script],{env:{...process.env,JOBBER_HOME:home},encoding:'utf8'});
  const first=run(); assert.equal(first.status,0,first.stderr);
  const path=join(home,'claude-channel.json');
  const entry=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(entry.mcpServers['jobber-updates'].type,'stdio');
  assert.equal(entry.mcpServers['jobber-updates'].command,process.execPath);
  assert.deepEqual(entry.mcpServers['jobber-updates'].args.slice(-6),['--home',home,'--session-id',destination.sessionId,'--config-directory',destination.configDirectory]);
  assert.match(first.stdout,/--resume.*--mcp-config.*--dangerously-load-development-channels server:jobber-updates/);
  assert.equal(statSync(path).mode&0o777,0o600);
  const saved=readFileSync(path,'utf8');
  assert.equal(run().status,0);
  assert.equal(readFileSync(path,'utf8'),saved);
  assert.equal(readFileSync(join(home,'config.json'),'utf8'),config);
  writeFileSync(path,'{"mcpServers":{}}');
  assert.notEqual(run().status,0);
  assert.equal(readFileSync(path,'utf8'),'{"mcpServers":{}}');
});
