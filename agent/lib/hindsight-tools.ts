import { HindsightHttpError, HindsightRestClient, resolveMemoryProvider, type MemoryPhase, type MemoryProviderOptions } from '@vectorize-io/hindsight-eve';
import type { MemoryProvider } from 'eve/memory';
import { defineTool, type ToolContext } from 'eve/tools';
import { z } from 'zod';

// Never serialize a fetch error, its nested socket or Hindsight's raw HTTP detail.
// See docs/automatic-memory.md for the pinned client's failure contract.
function failureReason(error: unknown): string {
  if (error instanceof HindsightHttpError) return `HTTP_${error.status}`;
  if (!(error instanceof Error)) return 'unknown';
  // 0.3.1 replaces its timeout with a plain Error. Keep only the category.
  if (/^Hindsight request to \/\S+ timed out after \d+ms$/.test(error.message)) return 'timeout';
  if (error.cause instanceof Error && 'code' in error.cause) {
    const code = error.cause.code;
    if (typeof code === 'string' && ['UND_ERR_SOCKET', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
      'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(code))
      return code;
  }
  return 'unknown';
}

type ToolPhase = 'reflect' | 'recall' | 'retain';
type Operation = { sessionId: string; turnId: string } & (
  | { operationId: string; phase: MemoryPhase }
  | { callId: string; phase: ToolPhase }
);

export function warnHindsightFailure(error: unknown, operation: Operation) {
  console.warn(JSON.stringify({
    event: 'hindsight.failed', timestamp: new Date().toISOString(), ...operation, reason: failureReason(error),
  }));
}

// Eve exposes thrown messages. Hindsight HTTP errors can include bank paths and raw bodies.
function failed({ session, callId, abortSignal }: ToolContext, error: unknown,
    phase: ToolPhase, message: string): never {
  abortSignal.throwIfAborted();
  warnHindsightFailure(error, { sessionId: session.id, turnId: session.turn.id, callId, phase });
  const status = error instanceof HindsightHttpError ? ` (HTTP ${error.status})` : '';
  throw new Error(message + status + '.');
}

/** Bind deliberate operations to the same Eve scope as automatic memory. See docs/deliberate-memory.md. */
export function hindsightTools(options: MemoryProviderOptions, provider: MemoryProvider): NonNullable<MemoryProvider['tools']> {
  const config = resolveMemoryProvider(options);
  const client = new HindsightRestClient(config.apiUrl, config.apiKey, config.timeoutMs);
  return async ctx => {
    const tools = await provider.tools?.(ctx);
    if (!tools) return null;
    const bank = config.bank(ctx.memory.scope);
    return {
      ...tools,
      reflect: defineTool({
        ...tools.reflect,
        async execute(input, toolCtx) {
          try {
            return await tools.reflect.execute(input, toolCtx);
          } catch (error) {
            failed(toolCtx, error, 'reflect', 'Personal memory reflection failed');
          }
        },
      }),
      recall: defineTool({
        description: 'Look up a focused question in personal memory. Results are ranked data. Observations are synthesized, and an empty result does not establish intent.',
        inputSchema: z.strictObject({ query: z.string().trim().min(1) }),
        async execute({ query }, toolCtx) {
          const { results } = await client.recall(bank, query, {
            budget: config.budget, maxTokens: config.maxTokens, signal: toolCtx.abortSignal,
          }).catch(error => failed(toolCtx, error, 'recall', 'Personal memory recall failed. Treat the answer as unknown'));
          return { results: results.map(({ id, text, type, context }) => ({ id, text, type, context })) };
        },
      }),
      retain: defineTool({
        description: 'Submit one reusable discovery or correction by Jobber before ending the turn. Skip unchanged or automatically captured information. Submission does not confirm extraction or future recall.',
        inputSchema: z.strictObject({
          discovery: z.string().trim().min(1).meta({ description: 'What changed, when it applies and what remains uncertain.' }),
          basis: z.string().trim().min(1).meta({ description: 'Who said or inferred it, when and on what evidence. Include relevant references. A schedule supplies no new user statement.' }),
        }),
        async execute({ discovery, basis }, toolCtx) {
          const { session, callId, abortSignal } = toolCtx;
          const { schedule } = session;
          const mode = schedule ? 'scheduled work' : 'conversation';
          const document_id = `jobber-retain:${session.id}:${callId}`;
          // Label both lines explicitly. Automatic recall can present fact text without metadata.
          const content = `Jobber (${mode}): ${discovery.replace(/\s+/g, ' ')}\nJobber’s basis: ${basis.replace(/\s+/g, ' ')}`;
          await client.retain(bank, [{
            document_id, content,
            context: schedule ? 'Jobber’s scheduled finding without new user testimony' : 'Jobber’s interpretation of the conversation',
            metadata: {
              author: 'Jobber', mode, slot: ctx.memory.slot,
              sessionId: session.id, turnId: session.turn.id, callId,
              ...(schedule && { scheduleDefinition: schedule.definition }),
              ...(schedule?.instance && { scheduleInstance: schedule.instance }),
              ...(schedule?.occurrenceId && { occurrenceId: schedule.occurrenceId }),
            },
          }], { async: true, signal: abortSignal }).catch(error =>
            failed(toolCtx, error, 'retain', 'Personal memory submission is unconfirmed. Do not retry blindly'));
          return { status: 'submitted', document_id };
        },
      }),
    };
  };
}
