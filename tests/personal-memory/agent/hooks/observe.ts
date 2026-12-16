import { defineHook } from 'eve/hooks';

export default defineHook({
  events: {
    'model.requested'(_event, ctx) {
      ctx.cancel('Check the memory boundary before inference.');
    },
  },
});
