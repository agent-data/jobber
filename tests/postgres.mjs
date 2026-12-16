// Explicit integration check with a disposable copy of PostgreSQL. See ../docs/storage.md.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { databaseOperation } from '../scripts/postgres.mjs';

function fresh() {
  const { PG0_EXECUTABLE: nativeBinary, PG0_INSTALLATION_DIR: pg0Installation } = process.env;
  assert.ok(nativeBinary && pg0Installation, 'Select pg0 and a disposable installation directory.');
  return { pg0Home: mkdtempSync(join(tmpdir(), 'jobber-postgres-')), nativeBinary, pg0Installation };
}
const instance = config => join(config.pg0Home, 'instances', 'jobber');
const passwordFile = config => join(instance(config), 'bootstrap.password');

test('a failed first start leaves a private credential for the next attempt', () => {
  const config = fresh();
  // A file in place of a directory makes real pg0 fail before initdb.
  const blocked = { ...config, pg0Installation: config.nativeBinary };
  assert.throws(() => databaseOperation(blocked, 'start'), /Managed PostgreSQL command failed/);
  const path = passwordFile(config);
  assert.equal(statSync(instance(config)).mode & 0o777, 0o700);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const saved = readFileSync(path, 'utf8');
  assert.ok(/^[a-f0-9]{64}$/.test(saved));
  assert.ok(startAndStop(config) === saved);
});

function startAndStop(config) {
  const started = databaseOperation(config, 'start');
  try {
    assert.ok(started.running);
    const { uri } = databaseOperation(config, 'connection');
    const url = URL.parse(uri);
    assert.ok(url && url.hostname === '127.0.0.1' && url.pathname === '/hindsight' && url.username === 'postgres');
    assert.ok(url.password && url.password === readFileSync(passwordFile(config), 'utf8'));
    assert.ok(!JSON.stringify(started).includes(url.password));
    return url.password;
  } finally {
    assert.equal(databaseOperation(config, 'stop').running, false);
  }
}

test('fresh clusters have distinct logins and restart with the original credential', () => {
  const first = fresh();
  const password = startAndStop(first);
  assert.ok(password === startAndStop(first));
  assert.ok(password !== startAndStop(fresh()));
  const dir = instance(first);
  assert.equal(statSync(join(dir, 'instance.json')).mode & 0o777, 0o600);
  for (const name of readdirSync(dir).filter(name => name.startsWith('.tmp'))) {
    const pgpass = statSync(join(dir, name, '.pgpass'), { throwIfNoEntry: false });
    if (pgpass) assert.equal(pgpass.mode & 0o777, 0o600);
  }
});

test('restart preserves existing data and refuses missing or mismatched credentials', () => {
  const config = fresh();
  const saved = startAndStop(config);
  const dir = instance(config);
  const credential = passwordFile(config);
  const state = join(dir, 'instance.json');
  const original = readFileSync(state);
  // Preserve real files while reproducing an incomplete restore. A blocked
  // installation also prevents a native launch with mismatched data.
  const blocked = { ...config, pg0Installation: config.nativeBinary };
  const data = join(dir, 'data');
  renameSync(data, data + '.saved');
  assert.throws(() => databaseOperation(blocked, 'start'), /matching/);
  renameSync(data + '.saved', data);
  const other = fresh();
  startAndStop(other);
  renameSync(credential, credential + '.saved');
  assert.throws(() => databaseOperation(config, 'start'), /bootstrap password/);
  renameSync(passwordFile(other), credential);
  assert.throws(() => databaseOperation(blocked, 'start'), /matching/);
  assert.ok(readFileSync(state).equals(original));
  renameSync(credential, passwordFile(other));
  // pg0 removes stopped metadata before writing a replacement.
  renameSync(state, state + '.saved');
  assert.throws(() => databaseOperation(config, 'start'), /bootstrap password/);
  renameSync(credential + '.saved', credential);
  assert.ok(startAndStop(config) === saved);
});
