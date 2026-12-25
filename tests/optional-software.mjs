import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectSoftware, linqExecutable, openCodeClientFactory, prepareSoftware } from '../scripts/optional-software.mjs';

const checkout = join(import.meta.dirname, '..');

function installation(t) {
  const root = mkdtempSync(join(tmpdir(), 'jobber-software-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Keep the base (including any preview packages) available to Node's ancestor lookup.
  symlinkSync(join(checkout, 'node_modules'), join(root, 'node_modules'));
  symlinkSync(join(checkout, 'patches'), join(root, 'patches'));
  for (const id of ['linq', 'opencode']) {
    const path = join(root, 'optional', id);
    mkdirSync(path, { recursive: true });
    for (const file of ['package.json', 'package-lock.json'])
      copyFileSync(join(checkout, 'optional', id, file), join(path, file));
  }
  process.env.npm_config_offline = 'true';
  return root;
}

test('review leaves the installation alone and ignores software in the base', async t => {
  const root = installation(t);
  const before = readdirSync(join(root, 'optional'), { recursive: true });
  for (const id of ['linq', 'opencode'])
    assert.equal((await inspectSoftware(id, root)).ready, false);
  assert.deepEqual(readdirSync(join(root, 'optional'), { recursive: true }), before);
});

test('prepare OpenCode alone and reuse its local delivery client without another download', async t => {
  const root = installation(t);
  assert.equal((await prepareSoftware('opencode', root)).reused, false);
  assert.equal((await inspectSoftware('opencode', root)).ready, true);
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  const create = await openCodeClientFactory(root);
  assert.equal(typeof create().session.prompt, 'function');
  assert.equal((await prepareSoftware('opencode', root)).reused, true);
});

test('prepare the local Linq command and reject a listener that loses its patch', async t => {
  const root = installation(t);
  assert.equal((await prepareSoftware('linq', root)).ready, true);
  const executable = linqExecutable(root);
  const result = spawnSync(process.execPath, [executable, 'webhooks', 'listen', '--help'], {
    encoding: 'utf8', env: { HOME: root, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' },
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--forward-to/);
  assert.equal((await inspectSoftware('opencode', root)).ready, false);
  assert.ok(executable.startsWith(join(realpathSync(root), 'optional/linq/')));
  // A preview base can still supply @oclif/core after the local dependency disappears.
  const core = join(root, 'optional/linq/current/node_modules/@oclif/core');
  renameSync(core, join(root, 'saved-core'));
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  renameSync(join(root, 'saved-core'), core);
  const listener = join(executable, '../../dist/commands/webhooks/listen.js');
  rmSync(listener);
  assert.equal((await inspectSoftware('linq', root)).ready, false);
  assert.throws(() => linqExecutable(root), /Linq.*setup/);
});

test('an offline repair failure preserves a working copy and allows retry', async t => {
  const root = installation(t);
  await prepareSoftware('opencode', root);
  const project = join(root, 'optional/opencode');
  const active = join(project, 'current');
  const prior = realpathSync(active);
  const cache = process.env.npm_config_cache;
  process.env.npm_config_cache = join(root, 'empty');
  const lock = join(active, 'package-lock.json');
  try {
    assert.equal((await prepareSoftware('opencode', root)).reused, true);
    // A lost copy of the installation lock requires verification by reinstall.
    renameSync(lock, join(root, 'saved-lock'));
    await assert.rejects(prepareSoftware('opencode', root), /OpenCode.*npm ci.*setup/);
    assert.equal(realpathSync(active), prior);
    renameSync(join(root, 'saved-lock'), lock);
    assert.equal(typeof (await openCodeClientFactory(root))().session.get, 'function');
  } finally {
    if (cache === undefined) delete process.env.npm_config_cache;
    else process.env.npm_config_cache = cache;
  }
  renameSync(lock, join(root, 'saved-lock'));
  assert.equal((await prepareSoftware('opencode', root)).reused, false);
  assert.equal((await inspectSoftware('opencode', root)).ready, true);
  assert.notEqual(realpathSync(active), prior);
});
