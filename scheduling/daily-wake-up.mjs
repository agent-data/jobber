import { AsyncLocalStorage } from 'node:async_hooks';

// The marker is authored control flow, never request input, authority, or an Eve
// operation ID. Only the initializer's native create receives default ownership.
// See DAILY-WAKE-UP.md for the provider contract and atomic ownership reference.
const initialization = new AsyncLocalStorage();
export function initializeDailyWakeUp(operation) { return initialization.run(true, operation); }
export function isDailyWakeUpInitialization() { return initialization.getStore() === true; }
const ownershipRead = new AsyncLocalStorage();
export async function readDailyWakeUpOwnership(operation, legacyTask) {
  const request = { captured: false, receipt: null, legacyTask };
  await ownershipRead.run(request, operation);
  if (!request.captured) throw new Error('Native scoped default ownership read was not performed.');
  return request.receipt;
}
export async function captureDailyWakeUpOwnership(read) {
  const request = ownershipRead.getStore();
  if (request) { request.receipt = await read(request.legacyTask); request.captured = true; }
}
