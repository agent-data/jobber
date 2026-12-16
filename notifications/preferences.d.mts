export function readNotificationPreferences(workspace: string): Promise<{path: string; content: string; available: boolean}>;
export function missingPreferences(path: string): {code: string; message: string};
