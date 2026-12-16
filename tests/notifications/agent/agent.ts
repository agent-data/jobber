import { defineAgent } from 'eve';
import { defineDynamic } from 'eve/models';

// The contract under test uses no language model. Fail before any inference.
export default defineAgent({
  model: defineDynamic(() => { throw new Error('This fixture must never run a model.'); }),
});
