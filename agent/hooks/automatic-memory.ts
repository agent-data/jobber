import type { SessionInfo } from 'eve/context';
import { deliveries, delivery, reply, type DeliveryObservation, type SessionView } from 'eve/events';
import { defineHook } from 'eve/hooks';
import { callerKey, currentExchange, exchange, type Exchange } from '../lib/automatic-memory';

function contribution(row: DeliveryObservation, session: SessionInfo) {
  const { principal, source, parts } = row;
  const caller = session.auth.current;
  if (!caller || !parts || row.reply) return null;
  if (!principal || principal.id !== caller.principalId || principal.type !== caller.principalType
      || principal.issuer !== caller.issuer) return null;
  if (!source || !('channel' in source) || source.scheduleId !== undefined || source.hook !== undefined) return null;
  // Eve 1.11 stamps routes with their registration name. Subscriptions can
  // reuse caller auth but have a different source. See docs/automatic-memory.md.
  if (!source.channel.startsWith('channel:')) return null;

  // Phone adapters can mix captions and generated attachment descriptions.
  // The native authenticator stays the same across channel registrations.
  const phone = caller.authenticator === 'linq-message' || caller.authenticator === 'telegram-webhook';
  if (phone && parts.length !== 1) return null;
  const text = parts.flatMap(part => part.kind === 'text' ? [part.text] : []).join('\n');
  return text.trim() ? { id: row.deliveryId, text } : null;
}

// The view includes a whole commit even when a delivery hook was missed.
// Use it for membership only. The hooks establish consumption order.
function complete(view: SessionView, session: SessionInfo, saved: Exchange) {
  const ids = new Set(saved.contributions.map(item => item.id));
  for (const row of deliveries(view, { turnId: saved.turnId })) {
    if (!ids.delete(row.deliveryId) && contribution(row, session)) return false;
  }
  return ids.size === 0;
}

export default defineHook({
  events: {
    'turn.started'({ data }, { session }) {
      const caller = callerKey(session);
      exchange.update(() => caller ? { turnId: data.turnId, caller, contributions: [] } : null);
    },
    'delivery.consumed'({ data }, { session, view }) {
      const { deliveryId, turnId } = data;
      const saved = currentExchange(session, turnId);
      if (!saved || saved.contributions.some(item => item.id === deliveryId)) return;
      const admitted = delivery(view, deliveryId);
      if (!admitted || admitted.turnId !== turnId) return;
      const item = contribution(admitted, session);
      if (!item) return;
      const next = { ...saved, contributions: [...saved.contributions, item] };
      exchange.update(() => ({ ...next, complete: complete(view, session, next) }));
    },
    'turn.settled'({ data }, { session, view }) {
      if (data.outcome !== 'completed') return;
      const saved = currentExchange(session, data.turnId);
      if (!saved?.contributions.length || !complete(view, session, saved)) return;
      // The last assistant history message can be narration before a tool.
      const text = reply(view, data.turnId)
        .flatMap(part => part.kind === 'text' && typeof part.value === 'string' ? [part.value] : [])
        .join('\n');
      exchange.update(() => ({ ...saved, reply: text }));
    },
  },
});
