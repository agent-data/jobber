import { createStorage } from '../scheduling/runtime.mjs';

// Use the same trusted importer for guided setup and operator-provided evidence.
// Resolve through the normal delivery boundary before enabling scheduled work.
export async function bindLinqSetup(uri, proof, authority) {
  const store = createStorage(uri, {
    applicationName: 'jobber-verified-linq-setup', schedule: false, supervise: false, migrate: false,
  });
  try {
    const destinations = store.notifications.destinations;
    const ref = await destinations.recordLinqSetup(proof, authority);
    const bound = await destinations.resolve(ref, authority);
    if (bound?.kind !== 'linq' || bound.chatId !== proof.chatId ||
        bound.ownerId !== proof.ownerId || bound.line !== proof.line)
      throw new Error('The saved Linq destination differs from the verified conversation. Check enrollment before starting.');
    return ref;
  } finally { await store.close(); }
}
