import { parseArgs } from 'node:util';
import { listModels } from '../models/discovery.mjs';
import { modelSettingsReport, readModelSettings, updateModelSettings } from '../models/settings.mjs';

import { accountProgress, login, loginStep } from './chatgpt-login.mjs';
import { modelOptions } from './setup-options.mjs';

export function selection(values, current) {
  const retained = current && values.provider === current.provider && values.model === current.model ? current : undefined;
  return {
    ...retained,
    provider: values.provider, model: values.model, reasoning: values.reasoning ?? retained?.reasoning ?? 'provider-default',
    ...(values.speed === undefined ? {} : { speed: values.speed }),
    ...(values['context-window'] === undefined ? {} : { modelContextWindowTokens: Number(values['context-window']) }),
  };
}

// Scriptable flags and JSON output let setup/pickers use the same operation.
// https://clig.dev/#interactivity
export async function modelCommand(args) {
  const [operation, ...rest] = args;
  if (operation === 'login' && rest.length === 0) return login();
  if (operation === 'list') {
    const { values } = parseArgs({ args: rest, options: { provider: modelOptions.provider, role: { type: 'string' }, search: { type: 'string' } } });
    if (!values.provider) throw new Error('Use models list --provider PROVIDER [--role main|deep|all] [--search TEXT].');
    const list = signal => listModels(values.provider, values.search, signal, values.role);
    const plan = values.provider === 'chatgpt';
    const result = plan ? await accountProgress('Reading ChatGPT account models', list) : await list();
    if (result.status === 'unavailable') throw new Error(plan ? result.next + ' ' + loginStep : result.next);
    return result;
  }
  if (operation === 'show' && rest.length === 0) return modelSettingsReport(readModelSettings());
  if (operation === 'pick' && rest.length === 0) {
    if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('The model picker needs an interactive terminal. Use models set with explicit flags in scripts.');
    const { modelPicker } = await import('./model-picker.mjs');
    return modelPicker();
  }
  if (operation !== 'set') throw new Error('Use models login for ChatGPT, models list --provider PROVIDER [--role main|deep|all] [--search TEXT], models pick, models show, or models set --role main|deep --provider PROVIDER --model MODEL --reasoning EFFORT. For deep review, use --role deep --follow-main.');
  const { values } = parseArgs({ args: rest, allowPositionals: false, options: {
    ...modelOptions, role: { type: 'string' }, 'follow-main': { type: 'boolean' },
  } });
  if (values['follow-main'] && (values.role !== 'deep' || values.provider || values.model || values.reasoning || values.speed || values['context-window'])) {
    throw new Error('--follow-main belongs to --role deep and cannot be combined with an explicit model selection.');
  }
  return updateModelSettings(values.role, values['follow-main'] ? { followMain: true } : current => selection(values, current));
}
