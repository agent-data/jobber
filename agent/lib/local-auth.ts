import { httpBasic, localDev } from 'eve/channels/auth';
import type { ScheduleAuthResult, SchedulePrincipalReference } from 'eve/schedules';
import { requiredEnvironment } from './config';
import { currentLinqScheduleCreator } from './linq-auth';

import { terminalOwner } from '../../notifications/destination.mjs';
export const localUsername = terminalOwner;
export function localAuthentication(request: Request) {
  return httpBasic({ username: localUsername, password: requiredEnvironment('JOBBER_CONNECTION_PASSWORD') })(request);
}
// Resolve the identities our existing local authenticators currently support.
// Passwords remain transport credentials; no password/permission snapshot is scheduled.
export async function currentScheduleCreator(principal: SchedulePrincipalReference): Promise<ScheduleAuthResult> {
  if (principal.type === 'user' && principal.authenticator === 'http-basic' && principal.principalId === localUsername
      && principal.issuer === undefined && principal.subject === undefined) {
    requiredEnvironment('JOBBER_CONNECTION_PASSWORD');
    return { attributes: {} };
  }
  if (principal.type === 'local-dev' && principal.authenticator === 'local-dev' && principal.principalId === 'local-dev'
      && principal.issuer === undefined && principal.subject === undefined) {
    // Reuse the documented native development-mode gate for this local execution.
    return await localDev()(new Request('http://127.0.0.1/')) ? { attributes: {} } : null;
  }
  return currentLinqScheduleCreator(principal);
}
