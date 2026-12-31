import { command } from './setup-commands.mjs';
import { readFileSync, statSync } from 'node:fs';
import { hasServingContext } from '../models/connections.mjs';
import { knownModelLimit } from '../models/discovery.mjs';
import { nativeSelection } from '../models/native.mjs';

// Use the sidecar from the packaged server, never a newer picker list or
// mutable compiler cache. Recheck these Eve internals on each upgrade.
// See docs/model-controls.md#eve-127-build-inspection.
const output = new URL('../.output/', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, output), 'utf8'));

// Only ENOENT establishes absence. Other errors need the ordinary
// unverified-build guidance. https://nodejs.org/api/errors.html#common-system-errors
function buildMissing() {
  try { statSync(new URL('jobber-config.json', output)); return false; }
  catch (error) { return error.code === 'ENOENT'; }
}

async function builtCatalog() {
  let source;
  try { source = read('.eve/compile/model-metadata.json'); }
  catch (error) {
    if (error.code === 'ENOENT' && buildMissing()) return null;
    throw error;
  }
  const eve = import.meta.resolve('eve/package.json');
  const { parseModelMetadata } = await import(new URL('dist/src/compiler/model-catalog.js', eve));
  const { resolveRuntimeModelSelection, InvalidRuntimeModelSelectionError } =
    await import(new URL('dist/src/models/resolve-model.js', eve));
  const metadata = parseModelMetadata(source);
  const missingWindow = error => error instanceof InvalidRuntimeModelSelectionError && error.message.includes('has no context window');
  return { metadata, missingWindow, resolve: selection => resolveRuntimeModelSelection({
    durability: 'live', selection, modelMetadata: async () => metadata,
  }) };
}

// An override bypasses Eve's max-output metadata too. Prefer a resolved
// native catalog entry. Only a provider's actual context limit can fill a
// missing entry, never its input or output limit. See docs/model-controls.md.
export async function withListedCapacity(choice, contextWindow) {
  if (choice.modelContextWindowTokens || !Number.isInteger(contextWindow) || contextWindow <= 0) return choice;
  let catalog;
  try {
    catalog = await builtCatalog();
    if (catalog) {
      await catalog.resolve(nativeSelection(choice));
      return choice;
    }
  } catch (error) {
    // An unreadable build or invalid selection needs review. Neither
    // establishes a missing entry that justifies a saved override.
    if (!catalog?.missingWindow(error)) return choice;
  }
  return { ...choice, modelContextWindowTokens: contextWindow };
}

const setupChoice = `Check --provider and --model in the same setup review or choose a compatible model with ${command('setup')}.`;

async function checkQuick(choice, issue, source, proposedMain) {
  if (issue) return { status: 'blocked', next: issue };
  try {
    const { quickDecision } = await import('../agent/lib/quick.ts');
    quickDecision(choice);
  } catch {
    return { status: 'blocked', next: proposedMain && source === 'main' ? setupChoice : `Check the quick review provider and exact model ID with ${command('models', 'show')}.` };
  }
  const result = { status: 'adapter-constructed' };
  if (source !== 'main') {
    const limit = knownModelLimit(choice.provider, choice.model, 'quick');
    if (limit) result.next = limit + '. Check the independent quick review model in ' + source + '.';
  }
  return result;
}

export async function modelReadiness({ effective, saved, quickIssue, quickSource }, { proposedMain = false } = {}) {
  const build = { scope: 'checkout', inspection: 'unverified' };
  const base = { build, authorization: 'unverified', inference: 'unverified', quick: await checkQuick(effective.quick, quickIssue, quickSource, proposedMain) };
  const rebuild = proposedMain ? 'After saving your choices, rebuild through setup.' : `Rebuild while stopped with ${command('build')}.`;
  if (buildMissing()) {
    build.inspection = 'pending-build';
    const pending = { status: 'pending-build', next: 'Check again after setup builds Jobber.' };
    return { ...base, main: pending, deep: pending };
  }
  try {
    build.inspection = read('jobber-native-models.json').evidence.status;
    const { summary, diagnostics } = read('.eve/discovery/diagnostics.json');
    build.diagnostics = { ...summary, codes: diagnostics.map(item => item.code) };
  } catch {
    build.next = 'Build diagnostics are incomplete. ' + rebuild;
  }
  try {
    const { metadata, missingWindow, resolve: resolveSelection } = await builtCatalog();
    build.fetchedAt = metadata.fetchedAt;
    build.catalogEntries = metadata.models.length;
    async function resolve(role) {
      const choice = effective[role];
      const proposed = proposedMain && role === 'main';
      const repair = proposed ? setupChoice : `Check the provider and exact model ID with ${command('models', 'pick')}.`;
      let selection;
      try {
        selection = nativeSelection(choice);
        const { reference } = await resolveSelection(selection);
        return { status: 'resolved', windowSource: choice.modelContextWindowTokens ? 'explicit' : 'catalog',
          contextWindowTokens: reference.contextWindowTokens, maxOutputTokens: reference.maxOutputTokens };
      } catch (error) {
        if (!selection) return { status: 'blocked', next: repair };
        if (!missingWindow(error))
          return { status: 'unverified', next: repair };
        // Eve's live host retains a constructed provider instance on a
        // lookup failure. A Gateway string cannot take that path.
        const gateway = typeof selection.model === 'string';
        // A ChatGPT subscription uses Eve's codex provider. Rebuilding the
        // same catalog can't establish its limit from the OpenAI API entry.
        // See docs/model-controls.md#check-a-model-or-repair-a-blocked-choice.
        if (!gateway && choice.provider === 'chatgpt') return { status: 'unknown-capacity' };
        if (hasServingContext(choice))
          return { status: 'unknown-capacity', next: 'Jobber checks the serving limit at use. For long searches, aim for 64K tokens if memory allows. Retry with the server running or use --context-window with a verified limit.' };
        if (proposed) return { status: gateway ? 'blocked' : 'unknown-capacity',
          next: (metadata.fetchedAt === null ? 'Restore access to ai-gateway.vercel.sh. ' : 'The build lacks this context window. ') +
            setupChoice + ' To keep this choice, repeat the review with --context-window set to the provider-verified token limit.' };
        const catalog = metadata.fetchedAt === null
          ? `Restore access to ai-gateway.vercel.sh and run ${command('build')} while stopped.`
          : `The build catalog lacks this model’s window. Check the exact language model ID or run ${command('build')} while stopped.`;
        return { status: gateway ? 'blocked' : 'unknown-capacity',
          next: catalog + ` Choose a compatible model with ${command('models', 'pick')} or use a provider-verified limit with ` +
            `${command('models', 'set --role')} ` + role + ' --provider PROVIDER --model MODEL --context-window TOKENS.' };
      }
    }
    const main = await resolve('main');
    return { ...base, main, deep: saved.deep.followMain ? main : await resolve('deep') };
  } catch {
    const unknown = { status: 'unverified', next: 'Cannot inspect this build’s model metadata. ' + rebuild };
    return { ...base, main: unknown, deep: unknown };
  }
}

export function conversationNext({ modelReadiness }) {
  if (modelReadiness?.main.status === 'blocked')
    return 'Repair the conversation model before asking Jobber for an answer.';
  return `Run ${command('connect')} to start a terminal conversation.`;
}

export function showModelReadiness(report, print = console.error) {
  if (!report) return;
  const { build, main, deep, quick } = report;
  const count = build.catalogEntries === undefined ? '' : `, ${build.catalogEntries} catalog entries`;
  print('Checkout build inspection  ' + build.inspection + count + '. Authorization and inference are unverified.');
  if (build.diagnostics?.codes.includes('compile/model-metadata-unavailable'))
    print('Eve could not read the model catalog (compile/model-metadata-unavailable).');
  // Next steps can embed a quoted launcher. Leave shell input on one line.
  if (build.next) console.error(build.next);
  function role(name, result, previous) {
    // Leave a non-blocking lookup with no action in the structured report.
    if (result.status === 'unknown-capacity' && !result.next) return;
    const outcome = result.status === 'resolved'
      ? `resolved, ${result.contextWindowTokens} context tokens (${result.windowSource})`
      : result.status === 'unknown-capacity' ? 'provider retained, context window unknown'
      : result.status.replaceAll('-', ' ');
    print(name + '  ' + outcome);
    if (result.next && result.next !== previous?.next) console.error(result.next);
  }
  role('Conversation and scheduled work', main);
  role('Deep review', deep, main);
  role('Quick review', quick);
}
