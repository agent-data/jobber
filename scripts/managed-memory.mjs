import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { publicBase } from '../models/direct-endpoints.mjs';
import { platformEnvironment } from './service-environment.mjs';

const dedicated = 'HINDSIGHT_API_LLM_API_KEY';

// A process override wins per variable. Never assemble a new target with
// a previous file credential, including on the first managed setup.
export function generationRoute(provider, processKeys) {
  const route = new Set();
  const endpoints = new Set();
  function check(prefix, parent, resetOnProvider = false) {
    const target = prefix + 'PROVIDER';
    const base = prefix + 'BASE_URL';
    const key = prefix + 'API_KEY';
    const providerName = process.env[target] ? target : parent?.providerName;
    const connection = (providerName ? process.env[providerName] : provider).toUpperCase();
    const reset = resetOnProvider && process.env[target];
    const endpoint = process.env[base] ? base : reset ? undefined : parent?.endpoint;
    const sdk = ['OPENAI', 'ANTHROPIC'].includes(connection) ? connection + '_BASE_URL' : undefined;
    // Track effective custom bases for setup, including a memory-only SDK.
    // The build digest below still covers every configured route setting.
    // Inheritance and provider resets: ../docs/managed-memory.md
    const effective = endpoint ?? sdk;
    if (effective && process.env[effective] && !publicBase(connection.toLowerCase(), process.env[effective]))
      endpoints.add(effective);
    if (processKeys.has(target)) {
      for (const name of [base, key, prefix + 'MODEL']) {
        if (process.env[name] && !processKeys.has(name))
          throw new Error(`${target} would inherit ${name} from the private .env. Remove it or override them together.`);
      }
    }
    if (prefix !== 'HINDSIGHT_API_LLM_' && process.env[target]) route.add(target);
    for (const name of new Set([base, endpoint ?? sdk])) {
      if (!name || process.env[name] === undefined) continue;
      route.add(name);
      if (process.env[key] && processKeys.has(name) !== processKeys.has(key)) {
        throw new Error(`Set ${name} and ${key} together in the same private environment or remove the stale assignment.`);
      }
    }
    return { providerName, endpoint };
  }
  const global = check('HINDSIGHT_API_LLM_');
  const retain = check('HINDSIGHT_API_RETAIN_LLM_', global);
  const reflect = check('HINDSIGHT_API_REFLECT_LLM_', global);
  check('HINDSIGHT_API_CONSOLIDATION_LLM_', global);
  check('HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_', reflect, true);
  check('HINDSIGHT_API_VLM_', retain, true);
  // Indexed members own independent endpoints and credentials.
  for (const name of Object.keys(process.env)) {
    const member = /^(HINDSIGHT_API_(?:(?:RETAIN|REFLECT|CONSOLIDATION|MENTAL_MODEL_REFRESH)_)?LLM_\d+_)PROVIDER$/.exec(name);
    if (member) check(member[1]);
  }
  // Compare managed routes across builds without persisting private URLs or keys.
  const digest = route.size ? hash('sha256', JSON.stringify([...route].sort().map(name => [name, process.env[name]]))) : undefined;
  return { digest, endpoints: [...endpoints] };
}

function generationKey(provider) {
  if (process.env[dedicated] !== undefined) return dedicated;
  const direct = provider.toLowerCase();
  if (direct !== 'anthropic' && direct !== 'openai') return;
  if (!publicBase(direct, process.env.HINDSIGHT_API_LLM_BASE_URL) ||
      !publicBase(direct, process.env[direct.toUpperCase() + '_BASE_URL'])) return;
  return direct.toUpperCase() + '_API_KEY';
}

// The model is supplied on launch. Only first setup may ask Hindsight to resolve it.
export function generationEnvironment({ provider, model, reasoning }) {
  const key = generationKey(provider);
  const memory = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(HINDSIGHT_API_|HF_|TRANSFORMERS_|TOKENIZERS_|TORCH_|OMP_|MKL_|UV_CACHE_DIR$|OPENAI_BASE_URL$|ANTHROPIC_BASE_URL$)/.test(name)));
  return { ...platformEnvironment(), ...memory, PYTHON_DOTENV_DISABLED: '1', HINDSIGHT_API_SKIP_LLM_VERIFICATION: 'true',
    HINDSIGHT_API_LLM_PROVIDER: provider, HINDSIGHT_API_LLM_MODEL: model, HINDSIGHT_API_LLM_REASONING_EFFORT: reasoning,
    [dedicated]: key && process.env[key] };
}

function authentication(info) {
  if (info.provider.toLowerCase() === 'chatgpt')
    return 'Check hindsight-admin chatgpt status. If needed, run hindsight-admin chatgpt login and allow plan usage. Eve sign-in is separate.';
  if (!info.needsKey) return 'Check the memory provider’s own authentication settings.';
  const key = generationKey(info.provider);
  if (key && process.env[key]?.trim()) return `Credential present in ${key}.`;
  if (key === dedicated) return `Set ${dedicated} privately or remove its empty assignment.`;
  return `Before starting, set ${dedicated}${key ? ' or ' + key : ''} privately.`;
}

// Use the same installation as managed start. Never surface raw Python errors,
// which can contain private configuration. See ../docs/managed-memory.md.
function readManagedGeneration(hindsight) {
  const { provider } = hindsight;
  const result = spawnSync(hindsight.python, ['-I', '-B', fileURLToPath(new URL('./hindsight-config.py', import.meta.url))], {
    encoding: 'utf8', env: generationEnvironment(hindsight),
  });
  const failure = new Error(`Cannot read managed Hindsight configuration with ${hindsight.python}. Check the installed Hindsight API, JOBBER_HINDSIGHT_PYTHON and provider settings or select JOBBER_HINDSIGHT_MODE=external.`);
  if (result.error || result.status !== 0 || result.signal) throw failure;
  let info;
  try { info = JSON.parse(result.stdout); } catch { throw failure; }
  if (info?.provider !== provider || typeof info.model !== 'string' || !info.model.trim()) throw failure;
  if (!info.hasDefault && !(hindsight.model && info.explicitOnly)) throw new Error(`No supported Hindsight selection for ${provider}. Set HINDSIGHT_API_LLM_PROVIDER to a supported memory provider and supply its credentials or use JOBBER_HINDSIGHT_MODE=external.`);
  return info;
}

export function checkManagedLaunch(hindsight) {
  if (!hindsight.provider || !hindsight.model) throw new Error('Run npm run setup to resolve managed Hindsight generation, then rebuild and restart.');
  const info = readManagedGeneration(hindsight);
  if (info.missing.length) throw new Error('Configure matching memory settings before starting: ' + info.missing.join(', '));
  if (info.needsKey && !info.hasKey) throw new Error(authentication(info));
}

export function memorySetup(hindsight, main) {
  if (hindsight.mode === 'external') return { message: 'External Hindsight. Its operator controls memory generation.' };
  const provider = hindsight.provider ?? main.provider;
  const info = readManagedGeneration({ ...hindsight, provider });
  const message = [
    `Managed Hindsight ${info.version} generation: ${provider} / ${info.model}${info.effort ? ' (' + info.effort + ')' : ''}.`,
    hindsight.model ? 'Confirm this configured choice before starting.' : 'Selected the installed provider default.',
    authentication(info),
    ...info.overrides,
    info.missing.length ? 'Before starting, configure matching ' + info.missing.join(', ') + '.' : '',
    'Access and inference are unverified.',
  ].filter(Boolean).join(' ');
  return { provider, model: info.model, message,
    credential: info.needsKey ? generationKey(provider) ?? dedicated : undefined, missing: info.missing };
}
