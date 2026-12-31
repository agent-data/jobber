import { defineState } from 'eve/context';
import { defineDynamic } from 'eve/models';
import { modelSettingsReport, readModelSettings, readRoleSelection, type ModelRole, type ModelSelection } from '../../models/settings.mjs';
import { servingSelection } from '../../models/server-context.mjs';
import { nativeSelection } from '../../models/native.mjs';

// The root hook and ordinary tools share one durable JSON value. A dynamic
// memo is private to its definition, and a model ID alone loses the route.
// https://eve.dev/docs/guides/hooks#execution-order
interface TurnModels {
  turnId: string;
  main: ModelSelection;
  quick: ModelSelection | null;
  quickIssue?: string;
}
const active = defineState<TurnModels | null>('jobber.turn-models', () => null);

export async function pinTurnModels(turnId: string, signal: AbortSignal) {
  const { effective, quickIssue } = modelSettingsReport(readModelSettings());
  const main = await servingSelection(effective.main, signal, true);
  const quick = effective.quick === effective.main ? main : effective.quick;
  active.update(() => ({ turnId, main, quick, ...(quickIssue ? { quickIssue } : {}) }));
  return { main, quick };
}

function current(turnId: string | undefined) {
  const saved = active.get();
  if (!saved || saved.turnId !== turnId) throw new Error('No saved model selection for this active Eve turn.');
  return saved;
}

export function turnSelection(turnId: string | undefined) {
  return current(turnId).main;
}

export function quickSelection(turnId: string | undefined) {
  const { quick, quickIssue } = current(turnId);
  if (!quick) throw new Error(quickIssue);
  return quick;
}

export function modelConfiguration(role: ModelRole) {
  return { model: defineDynamic(async context => {
    if (role === 'main') return nativeSelection(turnSelection(context.turn?.id));
    // Declared specialists have their own state and do not run root hooks.
    // https://eve.dev/docs/subagents#the-isolation-boundary
    const selection = await context.memo(['jobber-model', role, context.turn?.id ?? null], ({ abortSignal }) =>
      servingSelection(readRoleSelection(role), abortSignal));
    return nativeSelection(selection);
  }) };
}
