import { command } from './setup-commands.mjs';
import { confirm, isCancel } from '@clack/prompts';
import { spawnSync } from 'node:child_process';
import { memoryLoginCommand } from './managed-memory.mjs';
import { platformEnvironment } from './service-environment.mjs';
import { home } from './settings.mjs';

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
    cwd: home, encoding: 'utf8', stdio, env: { ...platformEnvironment(), PYTHON_DOTENV_DISABLED: '1',
      HINDSIGHT_API_LLM_CHATGPT_HOME: process.env.HINDSIGHT_API_LLM_CHATGPT_HOME },
  });
}

// 1.3.1 has no JSON status. Exit 0 alone can mean a saved registration
// without a session or a grant without plan consent. See docs/managed-memory.md.
function status(python) {
  console.error('Checking local Hindsight sign-in and plan permission…');
  const result = admin(python, ['status'], 'pipe');
  if (result.status === 1 && /^error: No ChatGPT plan credentials at /m.test(result.stderr))
    return { signedIn: false, planUsage: false };
  if (result.status === 0) {
    const session = /^Signed in: (yes|no)$/m.exec(result.stdout);
    const grant = /^Plan usage enabled: (yes|no)$/m.exec(result.stdout);
    if (session && grant) return { signedIn: session[1] === 'yes', planUsage: grant[1] === 'yes' };
  }
  return { signedIn: null, planUsage: null };
}

export async function checkMemorySignIn(review, hindsight, { interactive = false, standalone = false } = {}) {
  if (!review.memory.chatgpt) return;
  let grant = status(hindsight.python);
  if (interactive && grant.signedIn !== null && !(grant.signedIn && grant.planUsage)) {
    console.error(grant.signedIn ? 'Signed in. ChatGPT plan permission is missing.' : 'Hindsight needs a separate ChatGPT sign-in.');
    console.error('Background memory generation can use your plan or credits. Manage usage at https://chatgpt.com/settings/usage');
    const accepted = await confirm({ output: process.stderr, initialValue: false,
      message: 'Continue with ChatGPT in your browser and allow Hindsight to use your plan?' });
    if (isCancel(accepted)) return { ...review, status: 'cancelled',
      next: standalone ? signInSteps(review.models) : 'Hindsight’s ChatGPT permission check is pending.' };
    if (accepted) {
      console.error('Saved settings are preserved. If interrupted, resume with ' + memoryLoginCommand + '.');
      // Send both native streams only to the owner's terminal, even with stdout redirected.
      // https://nodejs.org/api/child_process.html#optionsstdio
      const result = admin(hindsight.python, grant.signedIn ? ['login', '--enable-plan-usage'] : ['login'], ['ignore', 2, 2]);
      if (result.status !== 0) console.error('Hindsight sign-in did not finish. Checking what was saved.');
      grant = status(hindsight.python);
    }
  }
  review.memory.authorization = grant;
  if (grant.signedIn && grant.planUsage) {
    if (interactive) console.error('Hindsight reports signed in with plan permission. Access and inference remain unverified.');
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
