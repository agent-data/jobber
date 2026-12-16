import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startFixture } from './personal-memory/fixture.mjs';

// Exercise each authored selector with a real, direct Eve tool invocation.
// No model, chat, scheduler or remote service. See docs/storage.md.
const privateNames = ['LINQ_WEBHOOK_SECRET', 'LINQ_API_KEY', 'AGENT_DATA_API_KEY',
  'HINDSIGHT_API_KEY', 'JOBBER_CONNECTION_PASSWORD', 'JOBBER_SCHEDULER_DATABASE_URL', 'JOBBER_NOTIFICATIONS_CONFIG'];

for (const role of ['main', 'posting_reviewer']) {
  test(`${role} can run host tools without inheriting private service settings`, async t => {
    const { client } = await startFixture(t, ({ root, env }) => {
      Object.assign(env, { NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' });
      for (const name of privateNames) env[name] ??= '';
      const path = name => join(root, 'agent', name);
      mkdirSync(JSON.parse(readFileSync(join(root, '.jobber-build/config.json'))).workspace, { recursive: true });
      // Direct calls run on the root agent. Load the reviewer's own selector
      // at the same relative depth to preserve its imports.
      if (role === 'main') cpSync('agent/sandbox.ts', path('sandbox.ts'));
      else {
        cpSync('agent/subagents/posting_reviewer/sandbox.ts', path('lib/review/sandbox.ts'));
        writeFileSync(path('sandbox.ts'), "export { environment, default } from './lib/review/sandbox';");
      }
      mkdirSync(path('tools'));
      writeFileSync(path('tools/inspect_shell.ts'), `
        import { defineTool } from 'eve/tools';
        import { z } from 'zod';
        export default defineTool({
          description: 'List environment names for the isolated host check.',
          inputSchema: z.object({}),
          async execute(_, ctx) {
            const shell = await ctx.getSandbox();
            const result = await shell.run({ command: "node -p 'JSON.stringify(Object.keys(process.env))'" });
            if (result.exitCode) throw new Error('Cannot run Node in the host shell.');
            return { parent: Object.keys(process.env), child: JSON.parse(result.stdout) };
          }
        });
      `);
      writeFileSync(path('channels/inspect-shell.ts'), `
        import { defineChannel, POST } from 'eve/channels';
        import { routeAuth } from 'eve/channels/auth';
        import { localAuthentication } from '../lib/local-auth';
        export default defineChannel({ routes: [
          POST('/eve/v1/probe/inspect-shell', async (request, { invokeTool }) => {
            const auth = await routeAuth(request, localAuthentication);
            if (auth instanceof Response) return auth;
            return Response.json(await invokeTool('inspect_shell', {}, { auth }));
          })
        ] });
      `);
    }, { memory: false });
    const response = await client.fetch('/eve/v1/probe/inspect-shell', { method: 'POST' });
    const result = await response.json();
    assert.equal(result.outcome, 'completed');
    const { parent, child } = result.output;
    assert.ok(privateNames.every(name => parent.includes(name)));
    assert.ok(['PATH', 'HOME', 'EVE_SKILLS_DIR'].every(name => child.includes(name)));
    assert.deepEqual(privateNames.filter(name => child.includes(name)), []);
  });
}
