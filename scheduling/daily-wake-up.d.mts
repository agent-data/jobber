export function initializeDailyWakeUp<T>(operation: () => Promise<T>): Promise<T>;
export function isDailyWakeUpInitialization(): boolean;
type LegacyTask = (principal: import('eve/schedules').SchedulePrincipalReference, scope: string) => boolean;
export function readDailyWakeUpOwnership(operation: () => Promise<unknown>, legacyTask?: LegacyTask): Promise<{ name: string; scheduleId: string; removedAt: Date | null } | null>;
export function captureDailyWakeUpOwnership(read: (legacyTask?: LegacyTask) => Promise<unknown>): Promise<void>;
