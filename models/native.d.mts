import type { LanguageModel } from 'ai';
import type { ModelSelection } from './settings.mjs';
export function nativeSelection(selection: ModelSelection): Pick<ModelSelection, 'reasoning' | 'modelContextWindowTokens'> & {
  model: LanguageModel;
  modelOptions?: { providerOptions: { gateway: { serviceTier: 'priority' } } };
};
