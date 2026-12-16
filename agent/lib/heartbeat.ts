import { AsyncLocalStorage } from 'node:async_hooks';
import type { SessionAuthContext } from 'eve/context';
import { byPrincipal, type ScheduleScopeContext, type ScheduleScopeResolverContext } from 'eve/schedules';
import { always, type ApprovalResponsePolicy } from 'eve/tools/approval';
import { requiredEnvironment } from './config';
import { enrolledHeartbeatOwner } from './linq-auth';
import { localUsername } from './local-auth';

export function localOwner(caller: SessionAuthContext | null) {
  return caller?.principalType === 'user' && caller.authenticator === 'http-basic'
    && caller.principalId === localUsername && caller.issuer === undefined && caller.subject === undefined;
}

export function delegatedOwner(ctx: ScheduleScopeContext) {
  return !ctx.session.schedule && !ctx.session.auth.steeredBy?.length && enrolledHeartbeatOwner(ctx.session.auth.current);
}

// Only this authenticated, fixed-purpose read may return the local byPrincipal
// value. It accepts no target, never initializes and exposes no task contents.
export async function ownerHeartbeat(signal: AbortSignal) {
  const password = requiredEnvironment('JOBBER_CONNECTION_PASSWORD');
  const response = await fetch(`http://127.0.0.1:${requiredEnvironment('PORT')}/eve/v1/schedules/daily-wake-up`, {
    signal, redirect: 'error', headers: { authorization: `Basic ${Buffer.from(`${localUsername}:${password}`).toString('base64')}` },
  });
  if (!response.ok) throw new Error(`Heartbeat read failed (HTTP ${response.status}). State is unverified.`);
  const result = await response.json();
  if (result.outcome !== 'completed' || !result.output?.ownerScope)
    throw new Error('Heartbeat read failed. State is unverified.');
  return result.output;
}

// Jobber's exact-name content inspector reads a payload by ID after native get.
// Supplemental metadata access must never authorize that second read.
export const personalTaskRead = new AsyncLocalStorage<boolean>();
export async function taskScope(ctx: ScheduleScopeResolverContext) {
  if (ctx.name && ['get', 'disable', 'enable', 'update', 'delete'].includes(ctx.operation)
      && !personalTaskRead.getStore() && delegatedOwner(ctx)) {
    const { ownerScope, schedule } = await ownerHeartbeat(ctx.abortSignal);
    if (schedule?.name === ctx.name) return ownerScope;
  }
  return byPrincipal(ctx);
}

// A response policy replaces Eve's requester-only check. Keep it, and recheck
// both the fixed requesting principal and the incoming sender against enrollment.
const authorizeScheduleResponse: ApprovalResponsePolicy = ({ request, response }) => {
  const caller = request.principal;
  const sender = response.principal;
  const same = caller && caller.principalType === sender.principalType && caller.principalId === sender.principalId
    && caller.authenticator === sender.authenticator && caller.issuer === sender.issuer;
  return same && (caller.authenticator !== 'linq-message' || (enrolledHeartbeatOwner(caller) && enrolledHeartbeatOwner(sender)))
    ? { status: 'allowed' }
    : { status: 'rejected', reason: 'Only the current enrolled requester can answer this schedule change.' };
};
export const scheduleChange = { request: always(), response: authorizeScheduleResponse };
