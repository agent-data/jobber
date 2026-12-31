import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

// Isolate native SDK credential resolution from the developer's accounts.
// The missing profile and missing ADC path are real, local failures.
function inspect(source) {
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { mkdtempSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { tmpdir } from 'node:os';
    import { execFileSync } from 'node:child_process';
    const home = mkdtempSync(join(tmpdir(), 'jobber-cloud-'));
    process.env.HOME = process.env.JOBBER_HOME = home;
    ${source}
  `], { cwd: new URL('../', import.meta.url), env: { TMPDIR: process.env.TMPDIR }, encoding: 'utf8' }));
}

test('cloud lists distinguish missing profile and missing ADC from provider rejection, with no account fallback', () => {
  const errors = inspect(`
    Object.assign(process.env, { AWS_REGION: 'us-west-2', AWS_PROFILE: 'default',
      GOOGLE_VERTEX_PROJECT: 'my-project', GOOGLE_VERTEX_LOCATION: 'us-central1',
      GOOGLE_APPLICATION_CREDENTIALS: join(home, 'missing-credentials.json') });
    const { discoverModels } = await import('./models/discovery.mjs');
    const errors = [];
    for (const provider of ['bedrock', 'vertexai'])
      await discoverModels(provider).catch(error => errors.push(error.message));
    console.log(JSON.stringify(errors));
  `);
  assert.match(errors[0], /AWS profile.*missing/i);
  assert.doesNotMatch(errors[0], /sso login/i);
  assert.match(errors[1], /GOOGLE_APPLICATION_CREDENTIALS/);
  assert.doesNotMatch(errors[1], /missing-credentials.json|gcloud auth/);
});

test('Eve shields saved cloud identities and absent settings from both shell and real project files', () => {
  const result = inspect(`
    writeFileSync(join(home, '.env'), [
      'AWS_PROFILE=default', 'AWS_REGION=us-west-2',
      'GOOGLE_VERTEX_PROJECT=my-project', 'GOOGLE_VERTEX_LOCATION=us-central1',
      'AZURE_RESOURCE_NAME=your-resource-name', 'AZURE_SUBSCRIPTION_ID=default'
    ].join('\\n'), { mode: 0o600 });
    Object.assign(process.env, { AWS_PROFILE: 'other', AWS_REGION: 'us-east-1',
      AWS_BEARER_TOKEN_BEDROCK: 'local input', AWS_SESSION_TOKEN: 'local input',
      AWS_ENDPOINT_URL: 'http://localhost:8889', AWS_ENDPOINT_URL_STS: 'http://localhost:8890',
      GOOGLE_APPLICATION_CREDENTIALS: '/private-path', CLOUDSDK_CONFIG: '/private-path', AZURE_CONFIG_DIR: '/private-path' });
    const { eveEnvironment } = await import('./scripts/settings.mjs');
    const env = eveEnvironment({ url: 'http://127.0.0.1:8888' });
    const project = mkdtempSync(join(tmpdir(), 'jobber-eve-'));
    writeFileSync(join(project, '.env.local'), [
      'AWS_CONFIG_FILE=/private-path', 'AWS_ENDPOINT_URL_BEDROCK_RUNTIME=http://localhost:8891',
      'AWS_ROLE_ARN=other', 'GOOGLE_VERTEX_LOCATION=global', 'CLOUDSDK_CONFIG=other', 'google_application_credentials=/private-path',
      'AZURE_SUBSCRIPTION_ID=other', 'AZURE_TENANT_ID=other'
    ].join('\\n'));
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', \`
      const eve = import.meta.resolve('eve/package.json');
      const { loadDevelopmentEnvironmentFiles } = await import(new URL('dist/src/internal/development-environment.js', eve));
      await loadDevelopmentEnvironmentFiles(process.argv[1]);
      const env = process.env;
      const conflict = Object.keys(env).filter(key => /^(AWS_|GOOGLE_|google_application_|CLOUDSDK_|AZURE_)/.test(key) &&
        /private-path|localhost|other|local input/.test(env[key]));
      console.log(JSON.stringify([env.AWS_PROFILE, env.AWS_REGION, env.GOOGLE_VERTEX_LOCATION, env.AZURE_SUBSCRIPTION_ID, conflict]));
    \`, project], { env, encoding: 'utf8' });
    console.log(output);
  `);
  assert.deepEqual(result, ['default', 'us-west-2', 'us-central1', 'default', []]);
});

test('the selected provider keeps its original cloud destination through dispatch', () => {
  const requests = inspect(`
    const seen = [];
    globalThis.fetch = async (url, init) => {
      const request = new URL(url);
      seen.push(request.origin + (request.hostname.endsWith('.openai.azure.com') ? request.pathname : ''));
      throw new DOMException('Stop before dispatch.', 'AbortError');
    };
    const { nativeSelection } = await import('./models/native.mjs');
    Object.assign(process.env, { AWS_REGION: 'us-west-2', AWS_BEARER_TOKEN_BEDROCK: 'local input',
      AZURE_RESOURCE_NAME: 'your-resource-name', AZURE_API_KEY: 'local input' });
    const selected = [
      nativeSelection({ provider: 'bedrock-key', model: 'openai.gpt-oss-120b-1:0' }),
      nativeSelection({ provider: 'azure', model: 'o3-mini' }),
    ];
    process.env.AWS_REGION = 'us-east-1';
    process.env.AZURE_RESOURCE_NAME = 'other';
    for (const { model } of selected) await model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Check access.' }] }],
    }).catch(error => { if (error.name !== 'AbortError') throw error; });
    console.log(JSON.stringify(seen));
  `);
  assert.deepEqual(requests, ['https://bedrock-runtime.us-west-2.amazonaws.com', 'https://your-resource-name.openai.azure.com/openai/v1/responses']);
});

test('managed memory scopes profile and ADC references to the selected service and honors independent settings', () => {
  const result = inspect(`
    Object.assign(process.env, { AWS_PROFILE: 'default', AWS_REGION: 'us-west-2', AWS_CONFIG_FILE: join(home, 'config'),
      AWS_ENDPOINT_URL: 'http://localhost:8889', AWS_ENDPOINT_URL_BEDROCK_RUNTIME: 'http://localhost:8890',
      AWS_SESSION_TOKEN: 'local input', AWS_BEARER_TOKEN_BEDROCK: 'local input',
      GOOGLE_VERTEX_PROJECT: 'my-project', GOOGLE_VERTEX_LOCATION: 'global', GOOGLE_APPLICATION_CREDENTIALS: join(home, 'adc') });
    const { generationEnvironment } = await import('./scripts/managed-memory.mjs');
    function fields(provider) {
      const env = generationEnvironment({ provider });
      return Object.fromEntries(Object.entries(env).filter(([field]) =>
        /^(AWS_|GOOGLE_|HINDSIGHT_API_LLM_(API_KEY|BASE_URL|VERTEXAI_))/.test(field))
        .map(([field, value]) => [field, value?.replace(home, '~')]));
    }
    const shared = ['bedrock', 'bedrock-key', 'vertexai'].map(fields);
    Object.assign(process.env, { JOBBER_MEMORY_AWS_PROFILE: 'work', JOBBER_MEMORY_AWS_REGION: 'us-east-1',
      HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID: 'my-other-project', HINDSIGHT_API_LLM_VERTEXAI_REGION: 'us-central1',
      HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY: join(home, 'service-account') });
    console.log(JSON.stringify([...shared, fields('bedrock'), fields('vertexai')]));
  `);
  const [profile, bearer, vertex, separate, account] = result;
  assert.equal(profile.AWS_REGION, 'us-west-2');
  assert.equal(profile.AWS_PROFILE, 'default');
  assert.equal(profile.AWS_CONFIG_FILE, '~/config');
  assert.equal(profile.HINDSIGHT_API_LLM_BASE_URL, 'http://localhost:8890');
  assert.equal(profile.HINDSIGHT_API_LLM_API_KEY ?? profile.AWS_BEARER_TOKEN_BEDROCK, undefined);
  assert.equal(profile.AWS_ENDPOINT_URL ?? profile.AWS_SESSION_TOKEN ?? profile.GOOGLE_APPLICATION_CREDENTIALS, undefined);
  assert.equal(bearer.AWS_PROFILE ?? bearer.AWS_CONFIG_FILE, undefined);
  assert.equal(bearer.HINDSIGHT_API_LLM_API_KEY, 'local input');
  assert.equal(vertex.HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID, 'my-project');
  assert.equal(vertex.HINDSIGHT_API_LLM_VERTEXAI_REGION, 'global');
  assert.equal(vertex.GOOGLE_APPLICATION_CREDENTIALS, '~/adc');
  assert.equal(vertex.AWS_CONFIG_FILE ?? vertex.AWS_PROFILE, undefined);
  assert.equal(separate.AWS_PROFILE, 'work');
  assert.equal(separate.AWS_REGION, 'us-east-1');
  assert.equal(separate.AWS_CONFIG_FILE ?? separate.HINDSIGHT_API_LLM_BASE_URL, undefined);
  assert.equal(account.HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID, 'my-other-project');
  assert.equal(account.HINDSIGHT_API_LLM_VERTEXAI_REGION, 'us-central1');
  assert.equal(account.HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY, '~/service-account');
  assert.equal(account.GOOGLE_APPLICATION_CREDENTIALS, undefined);
});

test('role chains surface the selected SSO source recovery without calling AWS or falling back to other keys', () => {
  // AWS SDK reference, IAM Identity Center and Assume role examples.
  const [error, attempts] = inspect(`
    const https = (await import('node:https')).default;
    const http = (await import('node:http')).default;
    let attempts = 0;
    https.request = http.request = () => {
      attempts++;
      throw new DOMException('Stop before dispatch.', 'AbortError');
    };
    const config = join(home, 'config');
    writeFileSync(config, [
      '[profile work]', 'role_arn = arn:aws:iam::123456789012:role/my-role-name', 'source_profile = dev',
      '[profile dev]', 'sso_session = my-sso', 'sso_account_id = 111122223333', 'sso_role_name = SampleRole',
      '[sso-session my-sso]', 'sso_region = us-east-1', 'sso_start_url = https://my-sso-portal.awsapps.com/start',
    ].join('\\n'));
    Object.assign(process.env, { AWS_CONFIG_FILE: config, AWS_PROFILE: 'work', AWS_REGION: 'us-west-2',
      AWS_BEARER_TOKEN_BEDROCK: 'local input', AWS_EC2_METADATA_DISABLED: 'true' });
    const { discoverModels } = await import('./models/discovery.mjs');
    const message = await discoverModels('bedrock').catch(error => error.message);
    console.log(JSON.stringify([message, attempts]));
  `);
  assert.match(error, /aws sso login/);
  assert.equal(attempts, 0);
});

test('a saved shared cloud grant excludes ambient memory-only overrides at login', () => {
  const actual = inspect(`
    writeFileSync(join(home, '.env'), [
      'GOOGLE_VERTEX_PROJECT=my-project', 'GOOGLE_VERTEX_LOCATION=global',
      'AWS_PROFILE=default', 'AWS_REGION=us-west-2', 'AZURE_RESOURCE_NAME=your-resource-name', 'AZURE_API_KEY=local',
    ].join('\\n'), { mode: 0o600 });
    Object.assign(process.env, { HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID: 'other',
      HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY: '/private-path',
      JOBBER_MEMORY_AWS_PROFILE: 'other', JOBBER_MEMORY_AWS_REGION: 'us-east-1',
      JOBBER_MEMORY_AZURE_RESOURCE_NAME: 'other', JOBBER_MEMORY_AZURE_API_KEY: 'other' });
    await import('./scripts/settings.mjs');
    const { generationEnvironment: env } = await import('./scripts/managed-memory.mjs');
    const { HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID: project, HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY: file } =
      env({ provider: 'vertexai' });
    const { AWS_PROFILE: profile } = env({ provider: 'bedrock' });
    const azure = env({ provider: 'azure' });
    console.log(JSON.stringify([project, !!file, profile, azure.HINDSIGHT_API_LLM_BASE_URL,
      azure.HINDSIGHT_API_LLM_API_KEY === 'local']));
  `);
  assert.deepEqual(actual, ['my-project', false, 'default', 'https://your-resource-name.openai.azure.com/openai/v1', true]);
});

test('saving cloud references cannot silently displace a separate terminal memory account', () => {
  const conflicts = inspect(`
    Object.assign(process.env, { HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID: 'my-project',
      HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY: '/private-path',
      HINDSIGHT_API_LLM_API_KEY: 'local input' });
    const { privateInputs } = await import('./scripts/setup-credentials.mjs');
    const inputs = privateInputs();
    const attempts = [];
    for (const [provider, fields] of [
      ['vertexai', { GOOGLE_VERTEX_PROJECT: 'other', GOOGLE_VERTEX_LOCATION: 'global' }],
      ['bedrock', { AWS_PROFILE: 'default', AWS_REGION: 'us-west-2' }],
    ]) {
      const names = Object.keys(fields);
      inputs.stage(fields);
      try { inputs.save(names, { hindsight: { provider, mode: 'managed' } }); }
      catch (error) { attempts.push(error.message); }
      inputs.discard(names);
    }
    console.log(JSON.stringify(attempts));
  `);
  assert.equal(conflicts.length, 2);
  for (const message of conflicts) {
    assert.match(message, /memory/);
    assert.doesNotMatch(message, /local input|private-path/);
  }
});

test('Azure v1 inference and deployment listing request their own scopes before invoking the CLI', () => {
  const scopes = inspect(`
    import { createRequire } from 'node:module';
    const { AzureCliCredential } = createRequire(import.meta.url)('@azure/identity');
    const seen = [];
    AzureCliCredential.prototype.getToken = async scope => {
      seen.push(...[scope].flat());
      throw new DOMException('Stop before the CLI.', 'AbortError');
    };
    Object.assign(process.env, { AZURE_RESOURCE_NAME: 'your-resource-name',
      AZURE_SUBSCRIPTION_ID: 'default', AZURE_RESOURCE_GROUP: 'myResourceGroup' });
    const { nativeSelection } = await import('./models/native.mjs');
    const { discoverModels } = await import('./models/discovery.mjs');
    const { model } = nativeSelection({ provider: 'azure-entra', model: 'o3-mini' });
    await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'Check access.' }] }] })
      .catch(error => { if (error.name !== 'AbortError') throw error; });
    await discoverModels('azure-entra').catch(() => {});
    console.log(JSON.stringify(seen));
  `);
  assert.deepEqual(scopes, ['https://ai.azure.com/.default', 'https://management.azure.com/.default']);
});

test('a missing AWS console login grant has its own recovery and redacts paths and identity', () => {
  // The AWS login credential provider's documented profile with no cache.
  const message = inspect(`
    const config = join(home, 'config');
    writeFileSync(config, '[default]\\nlogin_session = arn:aws:iam::0123456789012:user/username\\n');
    Object.assign(process.env, { AWS_CONFIG_FILE: config, AWS_PROFILE: 'default', AWS_REGION: 'us-west-2',
      AWS_LOGIN_CACHE_DIRECTORY: join(home, 'private-path'), AWS_EC2_METADATA_DISABLED: 'true' });
    const { discoverModels } = await import('./models/discovery.mjs');
    const error = await discoverModels('bedrock').catch(error => error.message);
    console.log(JSON.stringify(error));
  `);
  assert.match(message, /aws login --profile/);
  assert.doesNotMatch(message, /aws sso|private-path|arn:|username/);
});
