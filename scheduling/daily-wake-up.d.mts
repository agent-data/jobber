export function initializeDailyWakeUp<T>(operation: () => Promise<T>): Promise<T>;
export function isDailyWakeUpInitialization(): boolean;
export function readDailyWakeUpOwnership(operation: () => Promise<unknown>): Promise<{ name: string; scheduleId: string; removedAt: Date | null } | null>;
export function captureDailyWakeUpOwnership(read: () => Promise<unknown>): Promise<void>;
