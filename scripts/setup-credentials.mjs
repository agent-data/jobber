import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { isCancel, password } from '@clack/prompts';
import { inputSource, configPath, savedGenerationKey, environmentSource, memoryBinding, settings, connectionFields, directKeyIssue, envPath, home, fromShell, memoryInputIssue, readSettingsFile } from './settings.mjs';
import { configuredDestinations, destinationCredentials, notificationSettings } from '../notifications/destination.mjs';

import { privateInput, setPrivateInput } from '../models/direct-endpoints.mjs';
import { linqCredential } from './linq-settings.mjs';

import { checkPrivate, replacePrivate, withSave } from '../models/private-files.mjs';
import { connections, providerKeys, memoryProviders, memoryField } from '../models/connections.mjs';
export { providerKeys };
const fields = new Set([...Object.values(providerKeys), ...Object.values(memoryProviders).map(route => route.key).filter(Boolean), 'AGENT_DATA_API_KEY', 'LINQ_API_KEY',
  'HINDSIGHT_API_KEY', 'HINDSIGHT_API_LLM_API_KEY', 'JOBBER_LINQ_OWNER_PHONE', 'JOBBER_LINQ_LINE']);

for (const route of Object.values(memoryProviders)) if (route.cloud && route.key) fields.add(memoryField(route.key));

const connectionInputs = new Set(['HINDSIGHT_API_LLM_BASE_URL', 'HINDSIGHT_API_LLM_API_KEY',
  ...Object.values(connections).flatMap(route => [route.key, ...route.fields, ...(route.memoryFields ?? [])].filter(Boolean))]);

// Prompt, path and replacement guarantees and limits: ../docs/storage.md#private-input
export function checkHome() {
  const project = resolve(import.meta.dirname, '..');
  if (home === project || home.startsWith(project + sep))
    throw new Error('Set JOBBER_HOME outside the project before saving personal settings.');
  checkPrivate(home, true);
  checkPrivate(envPath);
}

export function requirePrivateHome() {
  checkHome();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  checkHome();
}

export function credentialSource(name) {
  if (fromShell(name)) return 'environment';
  return privateInput(name)?.trim() ? 'file' : 'missing';
}

// Edit only an unambiguous, single-line assignment. The runtime parser is
// authoritative for the entire document, including untouched keys.
// https://nodejs.org/api/util.html#utilparseenvcontent
function assign(source, name, value) {
  const prior = parseEnv(source);
  const expected = { ...prior, [name]: value };
  const pattern = new RegExp('^([ \\t]*(?:export[ \\t]+)?' + name + '[ \\t]*=[ \\t]*)(.*)$', 'gm');
  const matches = [...source.matchAll(pattern)];
  let start = source.length;
  let end = start;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let prefix = (source && !source.endsWith('\n') ? newline : '') + name + '=';
  if (matches.length || Object.hasOwn(prior, name)) {
    const match = matches[0];
    const token = match?.[2].match(/^('[^']*'|"[^"]*"|`[^`]*`|[^'"#`]*?)(?:[ \t]*(?:#.*)?)$/);
    if (matches.length !== 1 || !token || !Object.hasOwn(prior, name))
      throw new Error(`Keep one single-line ${name} assignment in ${envPath}, then retry.`);
    start = match.index + match[1].length;
    end = start + token[1].length;
    prefix = '';
  }
  for (const quote of ["'", '`', '"', '']) {
    if (quote && value.includes(quote)) continue;
    const candidate = source.slice(0, start) + prefix + quote + value + quote + (prefix ? newline : '') + source.slice(end);
    if (isDeepStrictEqual({ ...parseEnv(candidate) }, expected)) return candidate;
  }
  throw new Error(`Node cannot preserve this ${name} value in the private environment file. Supply it through your environment instead.`);
}

export function privateInputs() {
  checkHome();
  const readEnvironment = () => existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  let original = environmentSource;
  let baseline = readSettingsFile();
  function checkCurrent() {
    checkHome();
    checkPrivate(configPath);
    if (readEnvironment() !== original)
      throw new Error('The private environment changed. Review it and repeat setup.');
    if (!isDeepStrictEqual(readSettingsFile(), baseline))
      throw new Error('Settings changed during setup. Reopen setup to review them.');
  }
  // The wizard makes drafts visible to local configuration checks. Dropping
  // a draft must also restore the value those checks used before editing.
  const pending = new Map();
  function stageValue(name, value, binding) {
    const prior = pending.get(name) ?? { previous: privateInput(name), shell: fromShell(name), binding };
    pending.set(name, { ...prior, value });
    setPrivateInput(name, value);
  }
  function edits(names, hindsight = baseline.hindsight) {
    const changed = names.filter(name => pending.has(name));
    const fields = Object.create(null);
    for (const name of changed) {
      for (const field of connectionFields[name] ?? []) {
        if (fromShell(field) && privateInput(field)) fields[field] = privateInput(field);
      }
      fields[name] = pending.get(name).value;
    }
    // The next process applies saved connection precedence again. Never
    // displace a separate shell account by saving a direct chat key.
    const memory = memoryProviders[process.env.HINDSIGHT_API_LLM_PROVIDER ?? hindsight?.provider];
    if (hindsight?.mode !== 'external' && memory?.cloud &&
        changed.some(name => memory.fields.includes(name) || memory.memoryFields.includes(name))) {
      const external = [...memory.memoryFields, 'HINDSIGHT_API_LLM_BASE_URL', 'HINDSIGHT_API_LLM_API_KEY']
        .find(name => fromShell(name) && privateInput(name)?.trim());
      if (external) throw new Error('Saving this connection would change the terminal memory account. Keep ' +
        external + ' and the matching memory settings together in the private .env, or unset the override and reopen setup.');
    }
    const shellKey = fromShell('HINDSIGHT_API_LLM_API_KEY') && process.env.HINDSIGHT_API_LLM_API_KEY?.trim();
    const shellServer = fromShell('HINDSIGHT_API_LLM_BASE_URL') && process.env.HINDSIGHT_API_LLM_BASE_URL?.trim();
    if (changed.length && hindsight?.mode !== 'external' && (shellKey || shellServer)) {
      const next = { ...parseEnv(original), ...fields };
      const provider = next.HINDSIGHT_API_LLM_PROVIDER ?? hindsight?.provider;
      if (changed.includes(savedGenerationKey(provider, next)))
        throw new Error('Saving this connection would override your terminal’s ' +
          (shellKey ? 'HINDSIGHT_API_LLM_API_KEY' : 'HINDSIGHT_API_LLM_BASE_URL') +
          '. Keep the separate memory address and any key in your private .env, or unset the memory override to share the account. Reopen setup.');
    }
    return { changed, fields };
  }
  // Keep post-launch edits on the same guarded baseline as initial setup.
  // Saving intent never replays a credential edit or reconfigures a receiver.
  function updateConnection(id, edit) {
    const index = baseline.connections?.findIndex(item => item.id === id);
    const current = baseline.connections?.[index];
    if (!current) throw new Error('The selected connection changed. Reopen setup before continuing.');
    const next = edit(current);
    if (isDeepStrictEqual(current, next)) return;
    const candidate = { ...baseline, connections: baseline.connections.with(index, next) };
    settings(candidate);
    withSave(home, () => {
      checkCurrent();
      replacePrivate(configPath, JSON.stringify(candidate, null, 2) + '\n');
      baseline = candidate;
    });
  }
  return {
    // Resolve sign-in against this writer's committed configuration. Check
    // again after any prompt, without holding a lock across owner input.
    committed: () => settings(baseline).values,
    verify: () => withSave(home, checkCurrent),
    assistant(id, expected, choice) {
      updateConnection(id, current => {
        if (!isDeepStrictEqual(current.assistant, expected))
          throw new Error('The selected assistant changed. Reopen setup before continuing.');
        return { ...current, assistant: choice };
      });
    },
    deferPhone(id, deferred) {
      updateConnection(id, current => {
        if (deferred) return { ...current, deferred: true };
        const { deferred: prior, ...connection } = current;
        return connection;
      });
    },
    source: name => pending.has(name) ? 'entered' : credentialSource(name),
    // Only trusted connection editors can stage reviewed references and
    // an explicit empty key. The standalone credential command stays narrow.
    stage(values) {
      const entries = Object.entries(values);
      for (const [name, value] of entries) {
        if (!connectionInputs.has(name) || typeof value !== 'string' || /[\r\n\0]/.test(value))
          throw new Error('Choose a supported connection and single-line settings.');
      }
      for (const [name, value] of entries) {
        stageValue(name, value);
        inputSource(name, false);
      }
    },
    entered: names => names.filter(name => pending.has(name)),
    // An earlier, accepted edit may still be a draft. Restore that exact
    // value and origin on Back, including a key approved from the shell.
    undoConnection(names) {
      const earlier = this.entered(names).map(name => [name, pending.get(name), fromShell(name)]);
      return () => {
        this.discard(names);
        for (const [name, draft, shell] of earlier) {
          pending.set(name, draft);
          setPrivateInput(name, draft.value);
          inputSource(name, shell);
        }
      };
    },
    async collect(name, { stdin = false, replace = false, reuse = false, message = name, wizard = false, optional = false, address } = {}) {
      const issue = directKeyIssue(name) ?? memoryInputIssue(name);
      if (issue) throw new Error(issue);
      // Only named inputs from a selected receiver may extend the private prompt.
      // https://nodejs.org/api/environment_variables.html#variable-names
      if (!fields.has(name) && !linqCredential(name) && !/^JOBBER_TELEGRAM_(?:[A-Z0-9_]+_)?(?:BOT_TOKEN|WEBHOOK_SECRET|WEBHOOK_URL)$/.test(name) && (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
          !configuredDestinations(notificationSettings(readSettingsFile().notifications)).some(item => destinationCredentials(item).includes(name))))
        throw new Error('Choose a supported private input from setup’s credentials. Follow manualInputs at their original source.');
      if (fromShell(name) && !(wizard && Object.hasOwn(connectionFields, name))) throw new Error(`Your shell sets ${name} and overrides the file. Unset it before replacing the saved value.`);
      if (!replace && privateInput(name)?.trim()) throw new Error(`${name} is already saved. Use --replace to change it.`);
      if (stdin ? process.stdin.isTTY : !(process.stdin.isTTY && process.stderr.isTTY))
        throw new Error('Run this in your own terminal, or use --stdin with a private single-line file.');
      const value = reuse ? privateInput(name) : stdin ? readFileSync(0, 'utf8').replace(/\r?\n$/, '') : await password({
        message, output: process.stderr, validate: text => optional || text?.trim() ? undefined : 'Enter a value or press Escape to cancel.',
      });
      if (isCancel(value)) return false;
      if (optional && !value.trim()) return;
      if (!value.trim() || /[\r\n\0]/.test(value)) throw new Error(`Enter a single nonempty line for ${name}.`);
      stageValue(name, value, memoryBinding.address);
      if (name === 'HINDSIGHT_API_KEY') memoryBinding.address = address ?? settings(baseline).values.hindsight.url;
      return true;
    },
    discard(names) {
      for (const name of names) {
        if (!pending.has(name)) continue;
        const { previous, binding, shell } = pending.get(name);
        inputSource(name, shell);
        if (name === 'HINDSIGHT_API_KEY') memoryBinding.address = binding;
        setPrivateInput(name, previous);
        pending.delete(name);
      }
    },
    save(names, { publish, validate, address, hindsight, beforeSave } = {}) {
      const { changed, fields } = edits(names, hindsight);
      requirePrivateHome();
      const key = 'HINDSIGHT_API_KEY';
      const prior = parseEnv(original);
      const different = address && address !== memoryBinding.address;
      if (different && process.env[key] && fromShell(key))
        throw new Error('Pair your shell HINDSIGHT_API_KEY with HINDSIGHT_API_URL, or unset it before changing services.');
      if (different && pending.has(key))
        throw new Error('The Hindsight address changed after key entry. Enter its matching key before saving.');
      const bind = changed.includes(key) || (different && prior[key] && !prior.JOBBER_HINDSIGHT_KEY_URL);
      const source = bind ? assign(original, 'JOBBER_HINDSIGHT_KEY_URL', memoryBinding.address) : original;
      const candidate = Object.entries(fields).reduce((text, [name, value]) => assign(text, name, value), source);
      function check() {
        checkCurrent();
        validate?.();
      }
      // A second writer can publish during the review or shutdown. Prepare
      // the same candidate once. Never hold the writer lock across shutdown.
      if (beforeSave) {
        withSave(home, check);
        beforeSave();
      }
      return withSave(home, () => {
        check();
        if (candidate !== original) replacePrivate(envPath, candidate);
        const committed = publish?.(changed);
        original = committed?.seed ?? candidate;
        baseline = committed?.saved ?? baseline;
        for (const name of changed) pending.delete(name);
        return changed;
      });
    },
  };
}
