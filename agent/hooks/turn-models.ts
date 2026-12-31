import { defineHook } from 'eve/hooks';
import { pinTurnModels } from '../lib/models';
import { privateInput, publicBase } from '../../models/direct-endpoints.mjs';
import type { ModelSelection } from '../../models/settings.mjs';

function route(selection: ModelSelection) {
  const { provider, model, modelContextWindowTokens } = selection;
  const direct = ['openai', 'anthropic'].includes(provider) && publicBase(provider, privateInput(provider.toUpperCase() + '_BASE_URL'));
  return { provider, model, direct, ...(modelContextWindowTokens ? { modelContextWindowTokens } : {}) };
}

export default defineHook({
  events: {
    async 'turn.started'({ data }, ctx) {
      const { main, quick } = await pinTurnModels(data.turnId, ctx.occurrence.abortSignal);
      // The native model ID alone cannot distinguish a direct call from Gateway.
      // Keep this turn's route in its own stream, independently of later edits.
      if (ctx.session.auth.current?.attributes.terminal === 'interactive')
        ctx.emitData('jobber.models', { main: route(main), quick: quick && route(quick) }, { id: data.turnId, scope: 'session' });
    },
  },
});
