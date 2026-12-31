// Release-only inputs and the owner-visible access distinctions are in
// docs/provider-connections.md. No registry, accounts or model calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { servicePlan } from '../scripts/setup-services.mjs';
import { memoryProviders, providers } from '../models/connections.mjs';

const read = path => readFileSync(path, 'utf8');
const manifest = directory => JSON.parse(read(join(directory, 'package.json')));

function adapter(route) {
  if (route.client === 'gateway') return '@ai-sdk/gateway';
  return route.client.replace('eve/models/', '@ai-sdk/');
}

// ProviderV4 also requires non-language clients to define languageModel.
// Inspect the actual language interfaces, including delegated Vertex MaaS.
function languageClients() {
  assert.ok(process.env.AI_SDK_SOURCE, 'Set AI_SDK_SOURCE to the extracted AI SDK release');
  const root = join(process.env.AI_SDK_SOURCE, 'packages');
  assert.equal(manifest(join(root, 'ai')).version, manifest('node_modules/ai').version);
  const names = new Set(globSync('*/package.json', { cwd: root }).map(file => file.split('/')[0]));
  const clients = new Map();
  // Meta shipped after ai 7.1.4. Include the separately installed package.
  const packages = [...names].map(name => join(root, name));
  if (!names.has('meta')) packages.push('node_modules/@ai-sdk/meta');
  for (const directory of packages) {
    const { name, version, exports } = manifest(directory);
    if (!name.startsWith('@ai-sdk/')) continue;
    for (const entry of Object.keys(exports ?? {})) {
      const dir = join(directory, 'src', entry);
      const source = globSync('*-provider{,-base,-node}.ts', { cwd: dir })
        .map(file => read(join(dir, file))).join('\n');
      if (!/\blanguageModel\b/.test(source) || !/LanguageModelV\d+|extends OpenAICompatibleProvider/.test(source)) continue;
      if (name === '@ai-sdk/prodia') {
        // The only adapter wraps an image job. Revisit on a catalog change.
        const catalog = read(join(dir, 'prodia-model-catalog.ts'));
        assert.match(catalog, /languageModelIds = \['inference.nano-banana.img2img.v2'\]/);
        assert.match(catalog, /textGeneration: false/);
        continue;
      }
      clients.set(name + entry.slice(1), { name, version, source });
    }
  }
  return clients;
}

const clients = languageClients();

test('every released text adapter has a chat route with an installed client', () => {
  const routes = new Set(Object.values(providers).map(adapter).filter(name => name.startsWith('@ai-sdk/')));
  assert.deepEqual(routes, new Set(clients.keys()));
  const versions = new Map([...clients.values()].map(({ name, version }) => [name, version]));
  for (const [name, version] of versions) {
    assert.equal(manifest(join('node_modules', name)).version, version, name);
  }
});

test('each credential method in the language factories has a reviewed use', () => {
  const options = new Set();
  const covered = new Set();
  for (const [client, { source }] of clients) {
    for (const [settings] of source.matchAll(/^export interface \w+ProviderSettings\b[\s\S]*?(?=^})/gm)) {
      for (const [, field] of settings.matchAll(/^  (\w*(?:key|token|credential|auth|secret)\w*)\??:/gim)) {
        options.add(client + ' ' + field);
      }
    }
    for (const [, key] of source.matchAll(/environmentVariableName:\s*['"](\w*(?:API_?KEY|BEARER_TOKEN)\w*)['"]/g)) {
      options.add(client + ' ' + key);
    }
    if (source.includes("authMethod: 'oidc'")) options.add(client + ' oidc');
  }
  for (const route of Object.values(providers)) {
    const client = adapter(route);
    if (!clients.has(client)) continue;
    if (route.key) {
      covered.add(client + ' apiKey');
      // Generic compatible adapters have no provider-specific environment key.
      if (!['compatible', 'open-responses'].includes(route.auth)) covered.add(client + ' ' + route.key);
    }
    if (route.auth === 'profile') {
      // Native profile resolution supplies SigV4 credentials. Never save session tokens.
      for (const field of ['credentialProvider', 'accessKeyId', 'secretAccessKey', 'sessionToken'])
        covered.add(client + ' ' + field);
    }
    if (route.auth === 'entra') covered.add(client + ' tokenProvider');
    if (route.auth === 'adc') covered.add(client + ' googleAuthOptions');
  }
  // Review SDK-only options too. These do not grant user-facing access.
  // See docs/provider-connections.md for each distinction.
  for (const option of [
    '@ai-sdk/anthropic authToken', '@ai-sdk/gateway oidc', '@ai-sdk/google-vertex/anthropic generateAuthToken',
    '@ai-sdk/tencent secretId', '@ai-sdk/tencent secretKey', '@ai-sdk/tencent sessionToken',
  ]) covered.add(option);
  assert.deepEqual([...covered].sort(), [...options].sort());
});

test('each installed Hindsight generation client has a memory connection and matching key requirement', () => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  assert.ok(python, 'Set JOBBER_HINDSIGHT_PYTHON to the release interpreter');
  const { version, clients, keyless, federated, cliTokens } = JSON.parse(execFileSync(python, ['-I', '-B', 'tests/hindsight-providers.py'], {
    encoding: 'utf8', env: { HOME: process.env.HOME, PATH: process.env.PATH, PYTHON_DOTENV_DISABLED: '1' },
  }));
  const plan = servicePlan({ mode: 'managed', python });
  assert.ok(plan.hindsightInstalled, plan.issue ?? 'Check the installer and interpreter versions');
  assert.equal(version, plan.packages['hindsight-api']);
  const routes = Object.values(memoryProviders);
  assert.deepEqual(new Set(routes.map(route => route.hindsight)), new Set(clients));
  assert.deepEqual(new Set(routes.filter(route => !route.nativeAuth && (!route.key || route.optionalKey))
    .map(route => route.hindsight)), new Set(keyless));
  assert.deepEqual(routes.filter(route => route.nativeAuth && route.required.includes('ANTHROPIC_FEDERATION_RULE_ID'))
    .map(route => route.hindsight), federated);

  // Only the dedicated Copilot token is forwarded. Keep ambient GitHub
  // credentials out of memory workers. Claude and Cursor use private slots.
  const loginClients = routes.filter(route => !route.key && !route.cloud && !route.nativeAuth)
    .map(route => route.hindsight);
  const keys = routes.filter(route => route.key && (route.generationOnly || route.nativeAuth) && loginClients.includes(route.hindsight));
  assert.deepEqual(new Set(keys.map(route => route.hindsight)), new Set(Object.keys(cliTokens)));
  for (const { key, hindsight } of keys) {
    const native = key === 'JOBBER_CLAUDE_CODE_SETUP_TOKEN' ? 'CLAUDE_CODE_OAUTH_TOKEN' : key.replace(/^JOBBER_/, '');
    assert.deepEqual(cliTokens[hindsight], key === 'COPILOT_GITHUB_TOKEN' ? [key, 'GH_TOKEN', 'GITHUB_TOKEN'] : [native]);
  }
});
