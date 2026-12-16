import { hindsightMemory } from '@vectorize-io/hindsight-eve';
import { defineMemory, type MemoryTurnStartedContext, type MemoryTurnCompletedContext } from 'eve/memory';
import { currentExchange } from '../lib/automatic-memory';
import { config } from '../lib/config';
import { hindsightTools, warnHindsightFailure } from '../lib/hindsight-tools';

const options = { apiUrl: config.hindsight.url };

// onError only receives the phase and error. Bind IDs to this operation while
// leaving recovery and cancellation to the adapter. See docs/automatic-memory.md.
function automaticProvider({ session, turn, operationId }: MemoryTurnStartedContext | MemoryTurnCompletedContext) {
  return hindsightMemory({
    ...options,
    onError: (error, phase) => warnHindsightFailure(error, { sessionId: session.id, turnId: turn.id, operationId, phase }),
  });
}

function automaticInput({ session, turn }: MemoryTurnStartedContext | MemoryTurnCompletedContext) {
  const saved = currentExchange(session, turn.id);
  if (!saved?.complete || !saved.contributions.length) return null;
  const content = saved.contributions.map(item => item.text).join('\n');
  return { turn: { ...turn, input: [{ role: 'user' as const, content }] }, reply: saved.reply };
}

export default defineMemory({
  description: 'Recall the user’s background, preferences, conditions, and corrections. Preserve the difference between facts and uncertain interpretations.',
  namespace: config.memory.namespace,
  scope: config.memory.scope,
  provider: {
    tools: hindsightTools(options, hindsightMemory(options)),
    recall: {
      'turn.started'(ctx) {
        const input = automaticInput(ctx);
        return input ? automaticProvider(ctx).recall['turn.started']({ ...ctx, turn: input.turn }) : null;
      },
    },
    capture: {
      'turn.completed'(ctx) {
        const input = automaticInput(ctx);
        if (input?.reply === undefined) return;
        return automaticProvider(ctx).capture?.['turn.completed']?.({
          ...ctx, turn: input.turn, messages: [{ role: 'assistant', content: input.reply }],
        });
      },
    },
  },
});
