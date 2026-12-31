import { command } from './setup-commands.mjs';
import { isCancel } from '@clack/prompts';
import { choiceList } from './choice-list.mjs';
import { field, prose } from './setup-prompts.mjs';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ModelDiscoveryError } from '../models/discovery.mjs';
import { memoryLoginCommand } from './managed-memory.mjs';
import { platformEnvironment } from './service-environment.mjs';
import { home } from './settings.mjs';

// Use Hindsight's native expanduser before interpreting relative paths.
// A pre-save wizard may not have a working directory yet. Keep it absent
// until save and anchor only plain relative overrides. See managed-memory.md.
export function memoryGrantOptions() {
  const cwd = existsSync(home) ? home : undefined;
  const path = process.env.HINDSIGHT_API_LLM_CHATGPT_HOME;
  const relative = !cwd && path && !isAbsolute(path) && !path.startsWith('~');
  return { cwd, env: { ...platformEnvironment(), PYTHON_DOTENV_DISABLED: '1',
    HINDSIGHT_API_LLM_CHATGPT_HOME: relative ? home + sep + path : path } };
}

export async function memoryPlanModels(python, signal, authorize) {
  // Do not pass an outer AbortSignal or timer to execFile. SIGTERM could
  // interrupt Hindsight after OAuth rotation but before the grant is saved.
  signal?.throwIfAborted();
  let data;
  try {
    const result = await promisify(execFile)(python, ['-I', '-B', fileURLToPath(new URL('./hindsight-models.py', import.meta.url))], {
      ...memoryGrantOptions(), encoding: 'utf8',
    });
    data = JSON.parse(result.stdout);
  } catch {
    // Suppress raw child diagnostics. The account manager may include private data.
  }
  signal?.throwIfAborted();
  if (data?.error === 'login' && authorize) {
    const pending = await authorize();
    if (pending) throw new ModelDiscoveryError('Sign-in deferred or incomplete. Retry, enter an exact ID or go back to memory.');
    // Only a completed authorization permits a new lookup. The new Python
    // child reopens the grant and cannot use an earlier manager's account.
    return memoryPlanModels(python, signal);
  }
  if (!Array.isArray(data?.models)) {
    const reason = { version: 'Check the installed Hindsight version. This lookup requires 1.3.1.',
      login: 'Sign in to Hindsight separately and enable plan usage.',
      plan: 'The ChatGPT plan declined memory access.',
      401: 'Hindsight sign-in was rejected.', 403: 'The memory plan lacks permission.',
      429: 'A rate or plan limit prevented listing.' };
    throw new ModelDiscoveryError((reason[data?.error] ?? 'Could not list ChatGPT models for memory.') +
      ' Check the memory connection with ' + memoryLoginCommand + '.');
  }
  return { provider: 'chatgpt', source: 'Hindsight ChatGPT account', scope: 'account',
    observedAt: new Date().toISOString(), models: data.models };
}

export function usesEvePlan(models) {
  return Object.values(models).some(model => model?.provider === 'chatgpt');
}

export function signInSteps(models) {
  const eve = usesEvePlan(models);
  return (eve ? `If needed, finish Eve sign-in first with ${command('models', 'login')}. ` : '') +
    'Check Hindsight sign-in and plan permission in your private terminal.\n' + memoryLoginCommand;
}

// Use the installed admin CLI with the same user, working directory and
// credential home as managed start. Keep .env overrides and unrelated keys out.
// https://docs.python.org/3.12/using/cmdline.html#cmdoption-m
function admin(python, args, stdio) {
  return spawnSync(python, ['-I', '-B', '-m', 'hindsight_api.admin.cli', 'chatgpt', ...args], {
    ...memoryGrantOptions(), encoding: 'utf8', stdio,
  });
}

// 1.3.1 has no JSON status. Exit 0 alone can mean a saved registration
// without a session or a grant without plan consent. See docs/managed-memory.md.
function status(python) {
  console.error('\nChecking local Hindsight sign-in and plan permission…');
  return memoryGrantStatus(python);
}

export function memoryGrantStatus(python, { forRemoval = false } = {}) {
  const result = admin(python, ['status'], 'pipe');
  if (result.status === 1 && /^error: No ChatGPT plan credentials at /m.test(result.stderr))
    return { signedIn: false, planUsage: false };
  if (result.status === 0) {
    const session = /^Signed in: (yes|no)$/m.exec(result.stdout);
    const grant = /^Plan usage enabled: (yes|no)$/m.exec(result.stdout);
    if (session && grant) {
      const status = { signedIn: session[1] === 'yes', planUsage: grant[1] === 'yes' };
      // Hindsight can replace an account in the same directory. Compare
      // its native registration in memory only, never in setup output.
      if (forRemoval) {
        status.clientId = /^Client id: (.+)$/m.exec(result.stdout)?.[1];
        status.subject = /^Account: .* \(subject (.+)\)$/m.exec(result.stdout)?.[1];
      }
      return status;
    }
  }
  return { signedIn: null, planUsage: null };
}

// Hindsight 1.3.1 keeps the registration, even after local logout. A
// missing or unreadable file cannot verify this operation. See docs/uninstall.md.
export function signOutMemory({ python, clientId, subject }) {
  if (!clientId || !subject) throw new Error('Unverified Hindsight registration.');
  const result = admin(python, ['logout', '--local-only'], 'pipe');
  if (result.status !== 0) throw new Error('Local Hindsight logout failed.');
  const current = memoryGrantStatus(python, { forRemoval: true });
  if (current.signedIn !== false || current.clientId !== clientId || current.subject !== subject)
    throw new Error('Local Hindsight logout could not be verified.');
}

export async function checkMemorySignIn(review, hindsight, { interactive = false, standalone = false, draft = false, deferredSave = false, changeable = false } = {}) {
  if (!review.memory.chatgpt) return;
  let grant = status(hindsight.python);
  if (interactive && grant.signedIn !== null && !(grant.signedIn && grant.planUsage)) {
    prose(grant.signedIn ? '\nSigned in to Hindsight. ChatGPT plan permission is missing.'
      : '\nHindsight needs separate permission to use your ChatGPT plan for memory.');
    prose('Background memory generation can use your plan or credits.');
    field('  Manage usage at ', 'https://chatgpt.com/settings/usage');
    const accepted = await choiceList('Memory access', [
      ['login', grant.signedIn ? 'Enable ChatGPT plan usage for Hindsight' : 'Sign in with ChatGPT'],
      ...(changeable ? [['change', 'Change memory settings']] : []),
      ['later', 'Finish later'],
    ]);
    if (accepted === 'change') return { status: 'change' };
    if (accepted === 'later' && deferredSave) return { status: 'deferred' };
    if (isCancel(accepted)) return { ...review, status: 'cancelled',
      next: standalone ? signInSteps(review.models) : 'Hindsight’s ChatGPT permission check is pending.' };
    if (accepted === 'login') {
      console.error(draft ? '\nThis Hindsight sign-in survives cancellation. Your draft stays unsaved.'
        : '\nSaved settings are preserved. If interrupted, resume with ' + memoryLoginCommand + '.');
      // Send both native streams only to the owner's terminal, even with stdout redirected.
      // https://nodejs.org/api/child_process.html#optionsstdio
      const result = admin(hindsight.python, grant.signedIn ? ['login', '--enable-plan-usage'] : ['login'], ['ignore', 2, 2]);
      if (result.status !== 0) console.error('Hindsight sign-in did not finish. Checking what was saved.');
      grant = status(hindsight.python);
    }
  }
  review.memory.authorization = grant;
  if (grant.signedIn && grant.planUsage) {
    if (interactive) prose('Hindsight reports signed in with plan permission. Access and inference remain unverified.');
    return;
  }
  const reason = grant.signedIn === null
    ? 'Could not verify Hindsight sign-in. Check its environment and credential directory privately.'
    : grant.signedIn ? 'Hindsight lacks ChatGPT plan permission.' : 'Hindsight is not signed in to ChatGPT.';
  if (!standalone && !review.memory.chatgptRequired) {
    const warning = reason + ' Other configured providers may handle memory and charge separately. ' +
      'To repair this member, restart after running ' + memoryLoginCommand + ' privately.';
    review.notices.push(warning);
    if (interactive) console.error(warning);
    return;
  }
  return { ...review, status: 'needs-memory-login',
    next: interactive && !standalone ? reason : reason + ' Saved settings are preserved. ' + signInSteps(review.models) };
}
