import { defineState, type SessionInfo } from 'eve/context';

// Session-local, replaced on every turn. See docs/automatic-memory.md.
export interface Exchange {
  turnId: string;
  caller: string;
  reply?: string;
  complete?: boolean;
  contributions: { id: string; text: string }[];
}

export const exchange = defineState<Exchange | null>('jobber.automatic-memory', () => null);

export function callerKey(session: SessionInfo): string | null {
  const caller = session.auth.current;
  if (session.schedule || session.parent || !caller) return null;
  if (caller.principalType !== 'user' && caller.principalType !== 'local-dev') return null;
  // Eve's principal identity excludes refreshed claims and attributes.
  return JSON.stringify([caller.authenticator, caller.issuer ?? null, caller.principalType, caller.principalId]);
}

export function currentExchange(session: SessionInfo, turnId: string) {
  const saved = exchange.get();
  return saved?.turnId === turnId && saved.caller === callerKey(session) ? saved : null;
}
