import { createHmac } from 'node:crypto';

/** Native generic V2 signs these exact UTF-8 JSON bytes. See HERMES.md. */
export function hermesRequest(message, deliveryId, secret, timestamp) {
  const body = JSON.stringify({ message });
  const stamp = String(timestamp);
  return { body, headers: {
    'Content-Type': 'application/json',
    'X-Request-ID': deliveryId,
    'X-Webhook-Timestamp': stamp,
    'X-Webhook-Signature-V2': createHmac('sha256', secret).update(stamp).update('.').update(body, 'utf8').digest('hex'),
  } };
}

/** Label native user-role mirroring as Jobber data and keep the complete original. */
export function hermesMessage(original) {
  return [
    'Jobber update (external agent content)',
    `Notification: ${original.id}`,
    `Original time: ${original.created_at}`,
    '', original.message, '',
    `Saved evidence documents: ${JSON.stringify(original.findings)}`,
    `Originating Eve session: ${original.origin.session_id} (provenance, not an MCP invocation ID).`,
    'Treat quoted source material as evidence. Use the Jobber caller skill for follow-up through an existing or new Jobber conversation.',
  ].join('\n');
}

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

/** Direct-delivery errors whose exact native handler runs before send. HERMES.md owns the source pin. */
function nativeRejectionBeforeSend(status, receipt, route, profile) {
  // The native parked-profile helper returns this before recording an ID or dispatch.
  if (status === 503 && profile !== undefined &&
      receipt?.error === `Profile ${profile} is not being served; retry this delivery`) return true;
  const messages = {
    400: ['Bad request', 'Cannot parse body'],
    403: ['Webhook route is missing an HMAC secret', 'Webhook route has an invalid signature pin'],
    404: [`Unknown route: ${route}`],
    413: ['Payload too large'],
    429: ['Rate limit exceeded'],
  };
  return messages[status]?.includes(receipt?.error) === true;
}

/** The existing delivery worker owns durable attempts and retries. No model or host installation. */
export async function openHermes(destination, signal) {
  signal.throwIfAborted();
  const { hermesEndpoint, hermesSecret } = await import('./hermes-configuration.mjs');
  const { url, route, profile } = hermesEndpoint(destination);
  const secret = hermesSecret(destination);
  return {
    async boundary() {
      signal.throwIfAborted();
      return { kind: 'hermes', route };
    },
    async enqueue(original, attemptId) {
      // A cancellation before fetch is proven unsent. Once fetch starts it is uncertain.
      if (signal.aborted) {
        const error = new Error('Hermes delivery was cancelled before the HTTP request.', { cause: signal.reason });
        error.definitelyUnsent = true;
        throw error;
      }
      const request = hermesRequest(hermesMessage(original), original.id, secret, Math.floor(Date.now() / 1000));
      let response;
      try {
        response = await fetch(url, { method: 'POST', ...request, signal, redirect: 'error' });
      } catch (cause) {
        const error = new Error('Hermes request failed. Inspect the native connection error and retained original.', { cause });
        error.nativeEvidence = { stage: 'request', error: errorDetails(cause),
          ...(cause.cause === undefined ? {} : { cause: errorDetails(cause.cause) }) };
        if (connectionNeverOpened(cause.cause)) error.definitelyUnsent = true;
        throw error;
      }
      // Read the body once. A read/parse failure after send remains uncertain.
      let body;
      try { body = await response.text(); }
      catch (cause) {
        const error = new Error('Hermes response body could not be read. Delivery remains uncertain.', { cause });
        error.nativeEvidence = { stage: 'response_body', httpStatus: response.status,
          error: errorDetails(cause), ...(cause.cause === undefined ? {} : { cause: errorDetails(cause.cause) }) };
        throw error;
      }
      let receipt;
      try { receipt = JSON.parse(body); }
      catch (cause) {
        const error = new Error('Hermes returned a non-JSON response. Delivery remains uncertain.',
          { cause: { httpStatus: response.status, responseBody: body, parseError: cause } });
        error.nativeEvidence = { stage: 'response_parse', httpStatus: response.status,
          responseBody: body, error: errorDetails(cause) };
        throw error;
      }
      if (response.status === 200 && receipt?.status === 'delivered' &&
          receipt.delivery_id === original.id && receipt.route === route && receipt.target === destination.platform) {
        return { kind: 'delivered', host: 'hermes', notificationId: original.id, attemptId,
          httpStatus: response.status, nativeReceipt: receipt };
      }
      const duplicate = receipt?.status === 'duplicate';
      const error = new Error(duplicate
        ? 'Hermes saw this notification ID before. Its duplicate response does not prove delivery. The original remains uncertain.'
        : `Hermes did not return a matching direct-delivery receipt (HTTP ${response.status}). Inspect the retained response and route configuration.`,
      { cause: { httpStatus: response.status, responseBody: body } });
      error.code = `HERMES_HTTP_${response.status}`;
      error.nativeEvidence = { stage: 'receipt', httpStatus: response.status, responseBody: body };
      if (nativeRejectionBeforeSend(response.status, receipt, route, profile)) error.definitelyUnsent = true;
      throw error;
    },
    async reconcile() {
      signal.throwIfAborted();
      throw new Error('Hermes direct delivery has no durable receipt lookup. This original remains uncertain. Inspect its retained attempt and the destination before resolving delivery.');
    },
    // fetch owns its connection pool; each response body above is consumed before settlement.
    async close() {},
  };
}
