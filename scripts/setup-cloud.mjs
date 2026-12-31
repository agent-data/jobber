import { text } from '@clack/prompts';
import { resolve } from 'node:path';
import { memoryField } from '../models/connections.mjs';
import { privateInput } from '../models/direct-endpoints.mjs';
import { separateCloud } from './managed-memory.mjs';
import { ask, approve, output, say } from './setup-prompts.mjs';

// Region lookup uses the SDK's local configuration provider only. Resolving
// credentials here could refresh an account before an owner requests a list.
async function regionFor(profile) {
  const { BedrockClient } = await import('@aws-sdk/client-bedrock');
  const client = new BedrockClient({ profile });
  try { return await client.config.region(); }
  catch { return undefined; }
  finally { client.destroy(); }
}

async function field(message, initialValue, optional = false, hostname = false) {
  const { isValidHostnamePart } = await import('@ai-sdk/provider-utils');
  return (await ask(text({ output, message, initialValue,
    validate: value => {
      if (!value?.trim()) return optional ? undefined : 'Enter a value.';
      if (hostname && !isValidHostnamePart(value.trim())) return 'Enter one name without a domain or path.';
    },
  }))).trim();
}

function references(route, read) {
  const fields = {};
  for (const name of route.fields) {
    const value = read(name);
    if (!value) continue;
    fields[name] = name === 'CLOUDSDK_CONFIG' || /(_FILE|_DIRECTORY|_DIR|_CREDENTIALS)$/.test(name) ? resolve(value) : value;
  }
  return fields;
}

async function edit(route, current) {
  const fields = references(route, current);
  if (route.cloud === 'aws') {
    if (route.auth === 'profile') {
      fields.AWS_PROFILE = await field('Which AWS profile should Jobber use?', fields.AWS_PROFILE || process.env.AWS_DEFAULT_PROFILE || 'default');
      say('AWS manages this profile and renews supported sessions. Jobber saves the profile name and file references.');
    }
    const region = fields.AWS_REGION || process.env.AWS_DEFAULT_REGION || await regionFor(fields.AWS_PROFILE);
    fields.AWS_REGION = await field('AWS region', region, false, true);
    if (route.required.includes('ANTHROPIC_AWS_WORKSPACE_ID'))
      fields.ANTHROPIC_AWS_WORKSPACE_ID = await field('Claude workspace ID', fields.ANTHROPIC_AWS_WORKSPACE_ID);
    if (fields.AWS_ENDPOINT_URL_BEDROCK_RUNTIME || fields.AWS_ENDPOINT_URL)
      say('Check the custom AWS runtime address privately. Jobber will save it with this connection. Enter an exact model ID.');
  } else if (route.cloud === 'google') {
    fields.GOOGLE_VERTEX_PROJECT = await field('Google Cloud project', fields.GOOGLE_VERTEX_PROJECT ||
      process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT);
    fields.GOOGLE_VERTEX_LOCATION = await field('Vertex location', fields.GOOGLE_VERTEX_LOCATION || process.env.GOOGLE_CLOUD_LOCATION, false, true);
    say(fields.GOOGLE_APPLICATION_CREDENTIALS ? 'Using the file referenced by GOOGLE_APPLICATION_CREDENTIALS.' :
      fields.CLOUDSDK_CONFIG ? 'Using Application Default Credentials from CLOUDSDK_CONFIG.' :
      'Using Application Default Credentials for this computer account.');
  } else {
    fields.AZURE_RESOURCE_NAME = await field('Azure OpenAI resource name', fields.AZURE_RESOURCE_NAME, false, true);
    if (route.auth === 'entra') {
      say('Using Azure CLI. Listing deployments needs a subscription ID and resource group. Leave these blank for exact entry.');
      fields.AZURE_TENANT_ID = await field('Azure tenant ID (optional)', fields.AZURE_TENANT_ID, true);
      fields.AZURE_SUBSCRIPTION_ID = await field('Azure subscription ID (optional)', fields.AZURE_SUBSCRIPTION_ID, true);
      if (fields.AZURE_SUBSCRIPTION_ID)
        fields.AZURE_RESOURCE_GROUP = await field('Azure resource group (optional)', fields.AZURE_RESOURCE_GROUP, true);
      else fields.AZURE_RESOURCE_GROUP = '';
    } else say('Use an API key for this resource, then enter the exact deployment name.');
  }
  return fields;
}

function forMemory(fields) {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [memoryField(name), value]));
}

// Use the normal guarded file writer. A separate memory choice never
// rewrites chat. A later chat edit keeps a shared memory destination by
// default, including when the provider ID itself does not change.
export async function editCloud(route, { inputs, key, memory, chat, existing, lists }) {
  if (memory && (chat === route || separateCloud(route))) return;
  const names = [...route.fields, route.key, ...(existing?.memoryFields ?? []), ...route.memoryFields].filter(Boolean);
  const previous = Object.fromEntries(inputs.entered(names).map(name => [name, privateInput(name)]));
  function undo() {
    inputs.discard(names);
    inputs.stage(previous);
    if (route.key) lists.invalidate(route.key);
  }
  const fields = await edit(route, privateInput);
  const moved = name => Object.hasOwn(fields, name) && fields[name] !== privateInput(name);
  if (!memory && existing?.cloud === route.cloud && !separateCloud(existing) && existing.fields.some(moved)) {
    const shared = await ask(approve('Use the new cloud settings for managed memory too? [y/N]'));
    if (!shared) {
      const prior = references(existing, privateInput);
      if (existing.key && privateInput(existing.key)) {
        if (inputs.source(existing.key) === 'environment')
          throw new Error('Keep the existing memory key in your private .env before changing this cloud account.');
        prior[existing.key] = privateInput(existing.key);
      }
      inputs.stage(forMemory(prior));
      say('Managed memory will keep its previous cloud settings.');
    }
  }
  if (!memory && route.auth === 'entra' && moved('AZURE_RESOURCE_NAME') && privateInput('AZURE_API_KEY'))
    throw new Error('The saved Azure key belongs to a different resource. Update its resource and key together before using this Azure CLI connection.');
  const credential = route.key && (memory ? memoryField(route.key) : route.key);
  const replace = credential && privateInput(credential) && route.required.some(moved);
  const draft = memory ? forMemory(fields) : fields;
  // The key prompt checks that both halves have the same source. Keep an
  // existing shell pair together until the owner chooses whether to reuse it.
  const shell = credential && inputs.source(credential) === 'environment';
  if (!shell) inputs.stage(draft);
  if (credential && (replace || !['file', 'entered'].includes(inputs.source(credential)))) {
    if (replace) say('This destination needs its own key. Jobber will replace the previous key.');
    await key(credential, Boolean(replace));
    if (shell) inputs.stage({ ...draft, [credential]: privateInput(credential) });
  }
  if (memory) return 'exact';
  if (fields.AWS_ENDPOINT_URL_BEDROCK_RUNTIME || fields.AWS_ENDPOINT_URL ||
      route.auth === 'entra' && !(fields.AZURE_SUBSCRIPTION_ID && fields.AZURE_RESOURCE_GROUP)) return 'exact';
  return undo;
}
