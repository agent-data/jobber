import { defineChannel, GET, POST } from 'eve/channels';
import { routeAuth } from 'eve/channels/auth';
import { z } from 'zod';
import { localAuthentication } from '../lib/local-auth';
import { persistedDelivery, schedulerReady, verifyDelivery } from '../../scheduling/runtime.mjs';

import type { NotificationSetting } from '../lib/task-notification';
export interface TaskNotificationContext {
  notification: NotificationSetting;
  provenance: { source: 'dynamic'; definition: string; instance: string; occurrenceId: string } | { source: 'fixed' };
}
export default defineChannel<TaskNotificationContext | undefined, void, TaskNotificationContext & { inbox: string },
  { notification: NotificationSetting | undefined; provenance: TaskNotificationContext['provenance'] | undefined }>({
  metadata(state) { return { notification: state?.notification, provenance: state?.provenance }; },
  routes: [
    POST('/eve/v1/schedules/daily-wake-up', async (request, { invokeTool }) => {
      const auth = await routeAuth(request, localAuthentication);
      if (auth instanceof Response) return auth;
      return Response.json(await invokeTool('daily_wake_up', { operation: 'initialize' }, {
        auth: { ...auth, attributes: { ...auth.attributes, heartbeatRoute: 'initialize' } },
      }));
    }),
    GET('/eve/v1/schedules/daily-wake-up', async (request, { invokeTool }) => {
      const auth = await routeAuth(request, localAuthentication);
      if (auth instanceof Response) return auth;
      const params = new URL(request.url).searchParams;
      if (!params.has('name')) return Response.json(await invokeTool('daily_wake_up', { operation: 'heartbeat' }, {
        auth: { ...auth, attributes: { ...auth.attributes, heartbeatRoute: 'inspect' } },
      }));
      return Response.json(await invokeTool('daily_wake_up', {
        operation: 'get', name: params.get('name'), kind: params.get('kind') ?? undefined,
      }, { auth }));
    }),
    GET('/eve/v1/schedules/health', async request => {
      const auth = await routeAuth(request, localAuthentication);
      if (auth instanceof Response) return auth;
      return Response.json(await schedulerReady());
    }),
    POST('/eve/v1/schedules/deliver', async (request, { experimental }) => {
      const auth = await routeAuth(request, localAuthentication);
      if (auth instanceof Response) return auth;
      const { id } = z.object({ id: z.string() }).parse(await request.json());
      const saved = await persistedDelivery(id);
      if (!saved) return Response.json({ status: 'rejected', reason: 'Persisted schedule occurrence no longer exists.' });
      return Response.json(await experimental.schedules.deliver(saved.input, {
        providerKind: 'pg-boss', finalAttempt: saved.finalAttempt,
        verifyDelivery: () => verifyDelivery(saved.input),
      }));
    }),
  ],
  async receive({ message, target, ...send }, { from }) {
    return await from(target.inbox).send(message, { ...send, state: { notification: target.notification, provenance: target.provenance } });
  },
});
