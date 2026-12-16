import { createStorage, requiredRuntime } from '../../scheduling/runtime.mjs';
import { runtimeNotifications } from '../../notifications/destination.mjs';
import { serveEvents } from '../../notifications/events-stdio.mjs';
const store=createStorage(requiredRuntime('JOBBER_SCHEDULER_DATABASE_URL'),{
  applicationName:'jobber-events-native-check',schedule:false,supervise:false,migrate:false,
});
await serveEvents({store,destination:runtimeNotifications().destination,
  event:(kind,details)=>console.error(JSON.stringify({event:kind,...details})),
});
