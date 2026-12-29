import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { isCancel, password } from '@clack/prompts';
import { connectionBases, directKeyIssue, envPath, home, fromShell, memoryInputIssue, readSettingsFile } from './settings.mjs';
import { configuredDestinations, destinationCredentials, notificationSettings } from '../notifications/destination.mjs';

import { privateInput, setPrivateInput } from '../models/direct-endpoints.mjs';
import { linqCredential } from './linq-settings.mjs';

export const providerKeys = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gateway: 'AI_GATEWAY_API_KEY' };
const fields = new Set([...Object.values(providerKeys), 'AGENT_DATA_API_KEY', 'LINQ_API_KEY',
  'HINDSIGHT_API_KEY', 'HINDSIGHT_API_LLM_API_KEY', 'JOBBER_LINQ_OWNER_PHONE', 'JOBBER_LINQ_LINE']);

// Prompt, path and replacement guarantees and limits: ../docs/storage.md#private-input
function checkPrivate(path, directory = false) {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return;
  if (!(directory ? file.isDirectory() : file.isFile()) || file.uid !== process.getuid() || (file.mode & 0o077))
    throw new Error(`Check ownership and permissions on ${path}. Use a private ${directory ? 'directory (700)' : 'file (600)'} owned by your account.`);
}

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
  let original = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  // The wizard makes drafts visible to local configuration checks. Dropping
  // a draft must also restore the value those checks used before editing.
  const pending = new Map();
  return {
    source: name => pending.has(name) ? 'entered' : credentialSource(name),
    async collect(name, { stdin = false, replace = false, reuse = false, message = name, wizard = false, optional = false } = {}) {
      const issue = directKeyIssue(name) ?? memoryInputIssue(name);
      if (issue) throw new Error(issue);
      // Only named inputs from a selected receiver may extend the private prompt.
      // https://nodejs.org/api/environment_variables.html#variable-names
      if (!fields.has(name) && !linqCredential(name) && !/^JOBBER_TELEGRAM_(?:[A-Z0-9_]+_)?(?:BOT_TOKEN|WEBHOOK_SECRET|WEBHOOK_URL)$/.test(name) && (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
          !configuredDestinations(notificationSettings(readSettingsFile().notifications)).some(item => destinationCredentials(item).includes(name))))
        throw new Error('Choose a supported private input from setup’s credentials. Follow manualInputs at their original source.');
      if (fromShell(name) && !(wizard && Object.hasOwn(connectionBases, name))) throw new Error(`Your shell sets ${name} and overrides the file. Unset it before replacing the saved value.`);
      if (!replace && privateInput(name)?.trim()) throw new Error(`${name} is already saved. Use --replace to change it.`);
      if (stdin ? process.stdin.isTTY : !(process.stdin.isTTY && process.stderr.isTTY))
        throw new Error('Run this in your own terminal, or use --stdin with a private single-line file.');
      const value = reuse ? privateInput(name) : stdin ? readFileSync(0, 'utf8').replace(/\r?\n$/, '') : await password({
        message, output: process.stderr, validate: text => optional || text?.trim() ? undefined : 'Enter a value or press Escape to cancel.',
      });
      if (isCancel(value)) return false;
      if (optional && !value.trim()) return;
      if (!value.trim() || /[\r\n\0]/.test(value)) throw new Error(`Enter a single nonempty line for ${name}.`);
      const previous = pending.has(name) ? pending.get(name).previous : privateInput(name);
      pending.set(name, { previous, value });
      setPrivateInput(name, value);
      return true;
    },
    discard(names) {
      for (const name of names) {
        if (!pending.has(name)) continue;
        const { previous } = pending.get(name);
        setPrivateInput(name, previous);
        pending.delete(name);
      }
    },
    save(names) {
      if (!pending.size) return [];
      requirePrivateHome();
      const changed = names.filter(name => pending.has(name));
      if (!changed.length) return [];
      const candidate = changed.reduce((source, name) => {
        const base = connectionBases[name];
        if (base && fromShell(base) && privateInput(base)) source = assign(source, base, privateInput(base));
        return assign(source, name, pending.get(name).value);
      }, original);
      // Exclusive sibling creation serializes Jobber writers. A competing edit
      // or interrupted write remains available for the owner to inspect.
      const lock = envPath + '.update';
      let fd;
      try { fd = openSync(lock, 'wx', 0o600); }
      catch (error) {
        if (error.code === 'EEXIST')
          throw new Error(`Another credential update is active or interrupted. Wait for it to finish or inspect ${lock} privately before retrying.`);
        throw error;
      }
      let renamed = false;
      try {
        if ((existsSync(envPath) ? readFileSync(envPath, 'utf8') : '') !== original)
          throw new Error('The private environment changed. Review it and repeat setup.');
        writeFileSync(fd, candidate, { flush: true });
        checkPrivate(lock);
        renameSync(lock, envPath);
        renamed = true;
        original = candidate;
        for (const name of changed) pending.delete(name);
        return changed;
      } finally {
        closeSync(fd);
        if (!renamed) unlinkSync(lock);
      }
    },
  };
}
