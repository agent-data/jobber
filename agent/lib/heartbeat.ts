import { byPrincipal, type SchedulePrincipalReference, type ScheduleScopeContext } from 'eve/schedules';
import { jobberIdentity, localOwner } from './local-auth';

// This is the original Eve storage key, never the caller identity. Extensions
// outside Jobber's admission policy keep Eve's default scope. See DAILY-WAKE-UP.md.
export function taskScope(context: ScheduleScopeContext) {
  const caller = context.session.auth.current;
  return caller && jobberIdentity(caller) ? '["user","http-basic",null,"jobber-local"]' : byPrincipal(context);
}

// Only the original byPrincipal writers can move. Never infer ownership from
// the task label, an execution receipt or the presence of a destination.
export function legacyTask(principal: SchedulePrincipalReference, scope: string) {
  if (!principal || !jobberIdentity(principal)) return false;
  const { type, authenticator, issuer, principalId } = principal;
  const original = type === 'local-dev' ? 'local-dev' : JSON.stringify([type, authenticator, issuer ?? null, principalId]);
  if (localOwner(principal) || original !== scope)
    throw new Error('Cannot verify a prior Jobber schedule namespace. Check the original installation before initializing.');
  return true;
}
