import { SessionStrandedError, type ChannelSource, type RouteHandlerArgs } from 'eve/channels';
import { SessionNotActiveError } from 'eve/client';

type Delivery = Awaited<ReturnType<ChannelSource['send']>>;
type Admission = { reason: 'admitted'; deliveryId: string } | { reason: 'inactive' | 'unconfirmed' };

async function admitted(delivery: Delivery): Promise<Admission> {
  // Reading stops at admission. A timeout cancels observation only.
  // https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/client/delivery-events.ts#L13-L34
  for await (const event of delivery.stream({ signal: AbortSignal.timeout(15000) })) {
    if (event.type === 'delivery.admitted' && event.data.deliveryId === delivery.deliveryId)
      return { reason: 'admitted', deliveryId: delivery.deliveryId };
  }
  return { reason: 'unconfirmed' };
}

// Telegram's native POST returns before dispatch. Both send and respond can
// reject inside handlers that catch their own failures. Observe those handles
// without delaying native callback answers or replacing continuation lookup.
// https://eve.dev/docs/channels/custom#wrap-an-existing-channels-routes
export function trackAdmission<T>(args: RouteHandlerArgs<T>, idempotencyKey: string,
    attributes: Record<string, string> = {}, context: string[] = []) {
  const tasks: Promise<unknown>[] = [];
  let receipt: Promise<Admission> | undefined;
  let failed = false;
  async function observe(attempt: Promise<Delivery>, answer = false) {
    try {
      const delivery = await attempt;
      receipt = admitted(delivery).catch(() => ({ reason: 'unconfirmed' } as const));
      return delivery;
    } catch (error) {
      if (answer && (SessionStrandedError.is(error) ||
          SessionNotActiveError.is(error) && error.code === 'session_not_active'))
        receipt = Promise.resolve({ reason: 'inactive' });
      else failed = true;
      throw error;
    }
  }
  const actor = (auth: import('eve/context').SessionAuthContext | null) => auth && ({
    ...auth, attributes: { ...auth.attributes, ...attributes },
  });
  const wrapped: RouteHandlerArgs<T> = {
    ...args,
    waitUntil(task) {
      const observed = task.catch(() => { failed = true; });
      tasks.push(observed);
      args.waitUntil(observed);
    },
    async resolveSession(address) {
      try { return await args.resolveSession(address); }
      catch (error) { failed = true; throw error; }
    },
    from(address) {
      const source = args.from(address);
      return {
        ...source,
        send(message, options) {
          return observe(source.send(message, { ...options, auth: actor(options.auth), idempotencyKey, context: [...options.context ?? [], ...context] }));
        },
        respond(answers, options) {
          return observe(source.respond(answers, { ...options, auth: actor(options.auth), idempotencyKey, context: [...options.context ?? [], ...context] }), true);
        },
      };
    },
  };
  return {
    args: wrapped,
    async settled(): Promise<Admission | undefined> {
      await Promise.all(tasks);
      return failed ? { reason: 'unconfirmed' } : receipt;
    },
  };
}
