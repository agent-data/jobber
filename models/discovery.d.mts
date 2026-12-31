export const listingRoles: readonly ['main', 'deep', 'all'];
export function listModels(provider: string, search?: string, signal?: AbortSignal, role?: typeof listingRoles[number]): Promise<
  { provider: string; source: string; observedAt: string; access: string;
    models: { id: string; name: string; type?: string; priority?: boolean; contextWindow?: number; effort?: string[] }[] } |
  { provider: string; status: 'unavailable'; next: string }
>;
