import type { RouteHandlerArgs } from 'eve/channels';
// Consume the public route argument used by the qualified provider adapter. The
// named internal delivery types are not re-exported by Eve's channels barrel.
type Deliver = RouteHandlerArgs['experimental']['schedules']['deliver'];
export function deliver(args: RouteHandlerArgs, delivery: Parameters<Deliver>[0], verifyDelivery: () => Promise<boolean>): ReturnType<Deliver> {
  return args.experimental.schedules.deliver(delivery, { providerKind: 'pg-boss', verifyDelivery, finalAttempt: true });
}
