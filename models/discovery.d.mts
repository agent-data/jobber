export function listModels(provider: string, search?: string, signal?: AbortSignal): Promise<
  { provider: string; source: string; observedAt: string; access: string;
    models: { id: string; name: string; type?: string; priority?: boolean; contextWindow?: number; effort?: string[] }[] } |
  { provider: string; status: 'unavailable'; next: string }
>;
