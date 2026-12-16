import type { LanguageModel } from 'ai';
import type { ModelSelection } from './settings.mjs';
export function nativeSelection(selection: ModelSelection): Omit<ModelSelection, 'provider' | 'model'> & { model: LanguageModel };
