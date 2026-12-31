import { password } from '@clack/prompts';
import { serverURL } from '../models/connections.mjs';
import { privateInput } from '../models/direct-endpoints.mjs';
import { ask, approve, chooseExplicit, output, say } from './setup-prompts.mjs';
import { directKeyIssue } from './settings.mjs';

const memoryAddress = 'HINDSIGHT_API_LLM_BASE_URL';
const memoryKey = 'HINDSIGHT_API_LLM_API_KEY';

function address(value, route) {
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || /[?#]/.test(value)) return;
  if (route.auth === 'open-responses') return url.href;
  if (url.pathname === '/') url.pathname = '/v1';
  return url.href.replace(/\/$/, '');
}

// A failed list can be corrected in place. Keep the previous pair private
// until a model is chosen so Back leaves unrelated settings untouched.
export async function editServer(route, { inputs, lists, memory, shared, chatUses, edit }) {
  const dedicated = memory?.credential === memoryKey;
  const base = dedicated ? memoryAddress : route.base;
  const key = dedicated ? memoryKey : route.key;
  const current = serverURL(route, key);
  if (!edit && memory && current && (chatUses || inputs.source(base) === 'entered')) return;
  if (shared) say('This connection serves chat, scheduled work and managed memory. You can keep memory on the current server.');
  if (chatUses && memory) say('Editing memory access leaves chat on its current server.');
  const origin = URL.parse(current)?.origin;
  const previous = privateInput(key) ?? '';
  const full = route.auth === 'open-responses';
  say(route.name + (full ? ' · Enter the full Responses endpoint.' :
    ' · Enter the API base URL. Bare addresses use /v1.'));
  const keep = origin ? ' Enter keeps ' + (current === route.url ? current : origin + ' and its current path') + '.' : '';
  const entered = await ask(password({ output, clearOnError: true, message: 'Server address (masked).' + keep,
    validate: text => address(text?.trim() || current, route) ? undefined :
      'Enter an HTTP or HTTPS URL without credentials, query or fragment.',
  }));
  const next = address(entered?.trim() || current, route);
  const changed = next !== current;
  say('Server  ' + new URL(next).origin + ' · Jobber saves the address and optional key in your private .env.');
  const reuse = !changed && previous.trim() && !directKeyIssue(key) &&
    await ask(approve('Use the existing key for this server? [Y/n]', true));
  const token = reuse ? previous : (await ask(password({ output, message: 'Optional server key · Enter for no key' }))).trim();
  const different = changed || previous !== token;
  const separate = memory && chatUses && !dedicated;
  if (separate && !different) return;
  const values = separate ? { [memoryAddress]: next, [memoryKey]: token } : { [base]: next, [key]: token };
  if (shared && current && different) {
    const choice = await chooseExplicit('This server also handles managed memory', [
      ['chat', 'Change chat only · keep the previous memory server and key'],
      ['both', 'Change chat and managed memory together'],
    ]);
    if (choice === 'chat') {
      values[memoryAddress] = current;
      values[memoryKey] = previous;
    }
  }
  const fields = Object.keys(values);
  const earlier = Object.fromEntries(inputs.entered(fields).map(name => [name, privateInput(name)]));
  const invalidate = () => {
    if (Object.hasOwn(values, memoryKey)) lists.invalidate(memoryKey);
    if (!separate && !dedicated) lists.invalidate(key);
  };
  if (different) invalidate();
  if (separate) memory.credential = memoryKey;
  inputs.stage(values);
  return () => {
    inputs.discard(fields);
    inputs.stage(earlier);
    if (different) invalidate();
  };
}
