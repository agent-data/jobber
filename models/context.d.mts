import type { ClientSession, SessionStreamEvent } from 'eve/client';
import type { SessionView } from 'eve/events';
export function readSessionEvents(session: ClientSession, startIndex: number, signal?: AbortSignal): Promise<SessionStreamEvent[]>;
export function lastContext(view: SessionView): string;
