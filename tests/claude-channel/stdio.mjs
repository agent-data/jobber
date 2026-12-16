// Real native SDK subprocess for isolated protocol checks. No Claude process or model.
import { createStorage, requiredRuntime } from '../../scheduling/runtime.mjs';
import { runtimeNotifications } from '../../notifications/destination.mjs';
import { serveClaudeChannel } from '../../notifications/claude-stdio.mjs';
const store = createStorage(requiredRuntime('JOBBER_SCHEDULER_DATABASE_URL'), {
  applicationName: 'jobber-native-sdk-check-receiver', schedule: false, supervise: false, migrate: false,
});
await serveClaudeChannel({ store, destination: runtimeNotifications().destination,
  event: (kind, details) => console.error(JSON.stringify({ event: kind, ...details })),
});
