import type { AgentReasoningDefinition } from 'eve';
export type ModelRole = 'main' | 'deep';
export interface ModelSelection {
  provider: string;
  model: string;
  reasoning: AgentReasoningDefinition;
  speed?: 'standard' | 'fast';
  modelContextWindowTokens?: number;
}
export interface ModelSettings { main: ModelSelection; deep: ModelSelection | { followMain: true }; quick?: ModelSelection | { model: string } }
export function readModelSettings(): ModelSettings;
export function readRoleSelection(role: ModelRole): ModelSelection;
export function modelSettingsReport(models: ModelSettings): {
  saved: ModelSettings;
  effective: Record<ModelRole, ModelSelection> & { quick: ModelSelection | null };
  quickSource: 'main' | 'models.quick' | 'JOBBER_QUICK_MODEL';
  quickIssue?: string;
  scope: 'shared';
  applies: 'subsequent-turns';
  currentTurn: string;
  legacyEnvironmentIgnored: string[];
  execution: string;
};
type SavedRole = ModelSettings[ModelRole];
export function updateModelSettings(role: ModelRole, selection: SavedRole | ((current: SavedRole | undefined) => SavedRole), reviewed?: ModelSettings): ReturnType<typeof modelSettingsReport> & { status: 'saved' | 'unchanged' };
export const reasoningLevels: readonly ['provider-default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
