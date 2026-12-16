import { parseArgs } from 'node:util';
import { discoverModels, languageModels } from '../models/discovery.mjs';
import { modelSettingsReport, readModelSettings, updateModelSettings } from '../models/settings.mjs';

export const modelOptions = {
  provider: { type: 'string' }, model: { type: 'string' }, reasoning: { type: 'string' },
  'context-window': { type: 'string' },
};

export function selection(values, current) {
  const retained = current && values.provider === current.provider && values.model === current.model ? current : undefined;
  return {
    ...retained,
    provider: values.provider, model: values.model, reasoning: values.reasoning ?? retained?.reasoning ?? 'provider-default',
    ...(values['context-window'] === undefined ? {} : { modelContextWindowTokens: Number(values['context-window']) }),
  };
}

export async function setupChoice(args, current, io) {
  if (!args.length && (io || process.stdin.isTTY)) {
    const { pickSelection } = await import('./model-picker.mjs');
    return pickSelection(current, io);
  }
  if (!args.length && current) return undefined;
  const { values } = parseArgs({ args, options: modelOptions });
  if (!values.provider || !values.model) throw new Error('Choose a main model with npm run setup -- --provider PROVIDER --model MODEL.');
  return selection(values, current);
}

// Scriptable flags and JSON output let setup/pickers use the same operation.
// https://clig.dev/#interactivity
export async function modelCommand(args) {
  const [operation, ...rest] = args;
  if (operation === 'list') {
    const { values } = parseArgs({ args: rest, options: { provider: modelOptions.provider, search: { type: 'string' } } });
    if (!values.provider) throw new Error('Use models list --provider PROVIDER [--search TEXT].');
    const inventory = await discoverModels(values.provider);
    const search = values.search?.toLowerCase();
    const matches = languageModels(inventory).filter(row => !search || `${row.id} ${row.name}`.toLowerCase().includes(search));
    return { ...inventory, models: matches, access: 'Listing only. Account access and inference are unverified.' };
  }
  if (operation === 'show' && rest.length === 0) return modelSettingsReport(readModelSettings());
  if (operation === 'pick' && rest.length === 0) {
    if (!process.stdin.isTTY) throw new Error('The model picker needs an interactive terminal. Use models set with explicit flags in scripts.');
    const { modelPicker } = await import('./model-picker.mjs');
    return modelPicker();
  }
  if (operation !== 'set') throw new Error('Use models list --provider PROVIDER [--search TEXT], models pick, models show, or models set --role main|deep --provider PROVIDER --model MODEL --reasoning EFFORT. For deep review, use --role deep --follow-main.');
  const { values } = parseArgs({ args: rest, allowPositionals: false, options: {
    ...modelOptions, role: { type: 'string' }, 'follow-main': { type: 'boolean' },
  } });
  if (values['follow-main'] && (values.role !== 'deep' || values.provider || values.model || values.reasoning || values['context-window'])) {
    throw new Error('--follow-main belongs to --role deep and cannot be combined with an explicit model selection.');
  }
  return updateModelSettings(values.role, values['follow-main'] ? { followMain: true } : current => selection(values, current));
}
