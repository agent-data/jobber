import { Client } from 'undici';
import { isLoopback } from './destination.mjs';

// Node's connect/getaddrinfo failures precede an HTTP send. Other network failures
// can follow a side effect. Do not classify ECONNRESET or cancellation as unsent.
function connectionNeverOpened(error) {
  return (error?.syscall === 'connect' && error.code === 'ECONNREFUSED') ||
    (error?.syscall === 'getaddrinfo' && ['ENOTFOUND', 'EAI_AGAIN'].includes(error.code));
}

// Select documented diagnostic scalars, never serialize a request, socket or SDK object.
const errorDetails = error => Object.fromEntries(
  ['name', 'message', 'code', 'errno', 'syscall', 'address', 'port', 'hostname']
    .filter(field => ['string', 'number'].includes(typeof error?.[field]))
    .map(field => [field, error[field]]));

// Keep local credentials on the Mac even under NODE_USE_ENV_PROXY. A client
// belongs to this one attempt. Other requests keep the default dispatcher.
// https://nodejs.org/api/globals.html#custom-dispatcher
export function openWebhook({ host, url, signal, boundary, request, receipt }) {
  const dispatcher = isLoopback(url) ? new Client(url.origin) : undefined;
  return {
    async boundary() { signal.throwIfAborted(); return boundary; },
    async enqueue(original, attemptId) {
      let options;
      try {
        signal.throwIfAborted();
        options = request(original);
      } catch (cause) {
        throw Object.assign(new Error(host + ' could not prepare the request. Check the selected credential and cancellation.',
          { cause }), { definitelyUnsent: true });
      }
      let response;
      try {
        response = await fetch(url, { ...options, dispatcher, method: 'POST', signal, redirect: 'error' });
      } catch (cause) {
        const error = new Error(host + ' request failed. Inspect the native connection error and retained original.', { cause });
        error.nativeEvidence = { stage: 'request', error: errorDetails(cause),
          ...(cause.cause === undefined ? {} : { cause: errorDetails(cause.cause) }) };
        if (connectionNeverOpened(cause.cause)) error.definitelyUnsent = true;
        throw error;
      }
      let body;
      try { body = await response.text(); }
      catch (cause) {
        const error = new Error(host + ' response body could not be read. Delivery remains uncertain.', { cause });
        error.nativeEvidence = { stage: 'response_body', httpStatus: response.status,
          error: errorDetails(cause), ...(cause.cause === undefined ? {} : { cause: errorDetails(cause.cause) }) };
        throw error;
      }
      const httpStatus = response.status;
      let nativeReceipt, parseError;
      try { nativeReceipt = JSON.parse(body); }
      catch (cause) { parseError = cause; }
      // OpenClaw authentication errors are plain text. Match exact host outcomes
      // before deciding whether a malformed reply leaves delivery uncertain.
      const result = receipt(httpStatus, nativeReceipt, original.id, body);
      if (result.kind) return { kind: result.kind, host: host.toLowerCase(),
        notificationId: original.id, attemptId, httpStatus, nativeReceipt };
      const error = new Error(result.message ?? (host + ' returned no matching receipt (HTTP ' + httpStatus +
        '). Inspect the retained response and route configuration.'));
      error.code = host.toUpperCase() + '_HTTP_' + httpStatus;
      error.nativeEvidence = { stage: parseError ? 'response_parse' : 'receipt', httpStatus, responseBody: body,
        ...(parseError && { error: errorDetails(parseError) }) };
      if (result.definitelyUnsent) error.definitelyUnsent = true;
      throw error;
    },
    async reconcile() {
      signal.throwIfAborted();
      throw new Error(host + ' has no durable webhook receipt lookup. This original remains uncertain. Inspect the retained attempt and the receiving host before retrying.');
    },
    async close() { await dispatcher?.close(); },
  };
}
