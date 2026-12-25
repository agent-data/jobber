import { existsSync, readFileSync } from 'node:fs';

// Installed Eve 1.27 metadata supplies real constructor inputs. No test sends
// inference or assigns a product default. See docs/model-controls.md.
const file = process.env.JOBBER_TEST_MODEL_METADATA ?? new URL('../.eve/compile/model-metadata.json', import.meta.url);
if (!existsSync(file)) throw new Error('Build Jobber once or point JOBBER_TEST_MODEL_METADATA at an Eve 1.27 compile/model-metadata.json file.');
const { models } = JSON.parse(readFileSync(file, 'utf8'));
function direct(provider) {
  return models.filter(row => row.slug.startsWith(provider + '/'))
    .flatMap(row => row.providers.filter(entry => entry.provider === provider)
      .map(entry => ({ ...entry, slug: row.slug })));
}

const directModels = direct('openai');
export const [first] = directModels;
export const next = directModels.find(entry => entry.providerModelId !== first.providerModelId);
export const [other] = direct('anthropic');
export const main = { provider: first.provider, model: first.providerModelId, reasoning: 'provider-default' };
export const switched = { provider: next.provider, model: next.providerModelId, reasoning: 'low' };
export const specialist = { provider: other.provider, model: other.providerModelId, reasoning: 'medium' };
export const setupArgs = ['setup', '--provider', main.provider, '--model', main.model];
