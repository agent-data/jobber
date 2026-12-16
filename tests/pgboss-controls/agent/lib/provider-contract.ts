import type { ScheduleProvider } from 'eve/schedules';
import { pgBossScheduleProvider } from '../../../../scheduling/pgboss.mjs';
// Compile against the exported Eve interface, including the reusable implementation itself.
export function checkProviderContract(input: Parameters<typeof pgBossScheduleProvider>[0]): ScheduleProvider {
  return pgBossScheduleProvider(input).provider;
}
