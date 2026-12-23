import { openWebhook } from './webhook.mjs';
import { hermesEndpoint, hermesSecret } from './hermes-configuration.mjs';
import { Webhook } from 'standardwebhooks';

// Generic V2's signed identity changes with its timestamp. Standard Webhooks
// signs the original UUID too. Hermes treats bare keys as UTF-8. See HERMES.md.
export function hermesRequest(message, deliveryId, secret, timestamp) {
  const body = JSON.stringify({ message });
  const prefixed = secret.startsWith('whsec_');
  // Match the native verifier's rejection of blank decoded secrets (including
  // all NUL bytes). Let the signer enforce the actual base64 syntax.
  if (prefixed && !Buffer.from(secret.slice(6), 'base64').some(byte =>
    byte !== 0 && byte !== 32 && (byte < 9 || byte > 13)))
    throw new Error('Set a nonempty Hermes signing secret.');
  const signer = prefixed ? new Webhook(secret)
    : new Webhook(Buffer.from(secret, 'utf8'), { format: 'raw' });
  return { body, headers: {
    'Content-Type': 'application/json',
    'webhook-id': deliveryId,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signer.sign(deliveryId, new Date(timestamp * 1000), body),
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

/** Webhook errors whose exact native handler runs before send. HERMES.md owns the source pin. */
function nativeRejectionBeforeSend(status, receipt, route, profile, direct) {
  // The native parked-profile helper returns this before recording an ID or dispatch.
  if (status === 503 && profile !== undefined &&
      receipt?.error === `Profile ${profile} is not being served; retry this delivery`) return true;
  if (status === 503 && direct && receipt?.error === 'Replay receipt unavailable; retry this delivery') return true;
  const messages = {
    400: ['Bad request', 'Cannot parse body'],
    403: ['Webhook route is missing an HMAC secret', 'Webhook route has an invalid signature pin', `Route disabled: ${route}`],
    404: ['Unknown or unconfigured profile', `Unknown route: ${route}`],
    413: ['Payload too large'],
    429: ['Rate limit exceeded'],
  };
  return messages[status]?.includes(receipt?.error) === true;
}

export async function openHermes(destination, signal) {
  signal.throwIfAborted();
  const { url, route, profile } = hermesEndpoint(destination);
  const secret = hermesSecret(destination);
  const direct = destination.kind === 'hermes';
  return openWebhook({
    host: 'Hermes', url, signal, boundary: { kind: destination.kind, route },
    request: original => hermesRequest(hermesMessage(original), original.id, secret, Math.floor(Date.now() / 1000)),
    receipt(status, native, id) {
      if (native?.delivery_id === id && native.route === route) {
        if (direct && status === 200 && native.status === 'delivered' && native.target === destination.platform)
          return { kind: 'delivered' };
        if (!direct && status === 202 && native.status === 'accepted') return { kind: 'action_admitted' };
      }
      if (native?.status === 'duplicate') return {
        message: 'Hermes acknowledged a duplicate. The earlier outcome remains uncertain. Check the original and host.',
      };
      return { definitelyUnsent: nativeRejectionBeforeSend(status, native, route, profile, direct) };
    },
  });
}
