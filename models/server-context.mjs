import { connectionURL, providers, ollamaCloud } from './connections.mjs';
import { privateInput } from './direct-endpoints.mjs';

const usable = value => Number.isSafeInteger(value) && value > 0;
const digest = value => value?.replace(/^sha256:/, '');

// Always qualify access as local, including the default tag. See
// docs/model-controls.md#serving-context for scheduler and reload limits.
async function ollamaLimit(read, model, preload) {
  const base = model.replace(/:local$/i, '');
  const name = base.lastIndexOf(':') > base.lastIndexOf('/') ? base : base + ':latest';
  const request = { model: name + ':local' };
  const info = await read('/api/show', request);
  if (!info?.details?.format || info.remote_host || info.remote_model) return;
  if (usable(info.serving_context_length)) return info.serving_context_length;

  // /api/ps alone could describe a request with custom options. Only
  // turn.started may ask the scheduler for the default chat allocation.
  if (!preload) return;
  const loaded = await read('/api/chat', request);
  if (!loaded?.done || loaded.done_reason !== 'load') return;
  const manifest = info.manifests?.find(row => row.selected);
  const runner = manifest?.runner ?? info.details.runner;
  const processes = await read('/api/ps');
  const matches = processes?.models.filter(row => row.name === name &&
    (!runner || runner === row.runner) &&
    (!manifest?.digest || digest(manifest.digest) === digest(row.digest)));
  if (matches?.length === 1) return matches[0].context_length;
}

async function allocation({ provider, model }, signal, preload) {
  const api = connectionURL(provider).replace(/\/$/, '');
  const root = provider === 'llama-server' ? api : api.replace(/\/v1$/, '');
  const key = privateInput(providers[provider].key);
  async function read(path, body) {
    const headers = key ? { authorization: 'Bearer ' + key } : {};
    const response = await fetch(root + path, {
      headers: body ? { ...headers, 'content-type': 'application/json' } : headers,
      ...(body && { method: 'POST', body: JSON.stringify(body) }), signal, redirect: 'error',
    });
    if (response.ok) return response.json();
    await response.body?.cancel();
  }

  if (provider === 'ollama') return ollamaLimit(read, model, preload);
  if (provider === 'lmstudio') {
    const list = await read('/api/v1/models');
    const instances = list?.models.flatMap(row => row.loaded_instances ?? []).filter(row => row.id === model);
    if (instances?.length === 1) return instances[0].config?.context_length;
  } else {
    const list = await read('/models');
    const slots = list?.data.filter(row => row.id === model || row.aliases?.includes(model));
    if (slots?.length === 1) return slots[0].meta?.n_ctx;
  }
}

// Missing metadata leaves Eve's direct client and compaction behavior
// intact. Never turn a transient allocation into a saved model setting.
export async function servingSelection(selection, signal, preload = false) {
  const { provider, model, modelContextWindowTokens } = selection;
  if (modelContextWindowTokens || !['ollama', 'lmstudio', 'llama-server'].includes(provider) ||
      (provider === 'ollama' && ollamaCloud(model))) return selection;
  try {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    const limit = await allocation(selection, deadline, preload);
    if (usable(limit)) return { ...selection, modelContextWindowTokens: limit };
  } catch {
    // The selected provider still owns real request failures.
  }
  return selection;
}
