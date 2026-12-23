import { httpBasic, localDev, withAuthChallenges } from 'eve/channels/auth';
import type { ScheduleAuthResult, SchedulePrincipalReference } from 'eve/schedules';
import { requiredEnvironment } from './config';
import type { SessionAuthContext } from 'eve/context';

import { terminalOwner } from '../../notifications/destination.mjs';
export const localUsername = terminalOwner;
export function localAuthentication(request: Request) {
  return httpBasic({ username: localUsername, password: requiredEnvironment('JOBBER_CONNECTION_PASSWORD') })(request);
}
// Declare Basic for MCP challenges and the public A2A card while loading the
// password only on requests. See https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/channels/a2a.mdx#authentication
export const trustedCaller = withAuthChallenges(localAuthentication, [
  { scheme: 'Basic', parameters: { realm: 'eve', charset: 'UTF-8' } },
]);

// These are Eve's projections at admitted channels, also stored without
// attributes on each assigned occurrence. See scheduling/DAILY-WAKE-UP.md.
type Identity = SchedulePrincipalReference | SessionAuthContext;
export function localOwner(caller: Identity | null) {
  return caller !== null && ('type' in caller ? caller.type : caller.principalType) === 'user'
    && caller.authenticator === 'http-basic' && caller.principalId === localUsername
    && caller.issuer === undefined && caller.subject === undefined;
}

export function jobberIdentity(caller: Identity) {
  const type = 'type' in caller ? caller.type : caller.principalType;
  const { authenticator, issuer, principalId, subject } = caller;
  if (type === 'local-dev') return authenticator === 'local-dev' && principalId === 'local-dev'
    && issuer === undefined && subject === undefined;
  if (type !== 'user') return false;
  if (authenticator === 'linq-message') return issuer === 'linq' && !!subject && principalId === `linq:${subject}`;
  if (authenticator === 'telegram-webhook') return subject === undefined && !!issuer
    && /^telegram(?::-?\d+)?$/.test(issuer) && principalId.startsWith(`${issuer}:`)
    && /^\d+$/.test(principalId.slice(issuer.length + 1));
  return localOwner(caller);
}

// Eve calls this after the provider verifies the exact claimed occurrence,
// its saved assignment and today's task controls. Disconnecting the editor
// does not revoke that work. Returning attributes keeps Eve's real identity.
export async function currentScheduleCreator(principal: SchedulePrincipalReference): Promise<ScheduleAuthResult> {
  if (!jobberIdentity(principal)) return null;
  if (localOwner(principal)) {
    requiredEnvironment('JOBBER_CONNECTION_PASSWORD');
    return { attributes: {} };
  }
  if (principal.type === 'local-dev') {
    // Reuse the documented native development-mode gate for this local execution.
    return await localDev()(new Request('http://127.0.0.1/')) ? { attributes: {} } : null;
  }
  return { attributes: {} };
}
