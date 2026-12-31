// Hindsight 1.3.1's native file setting is distinct from the model alias.
// Keep the installed defaults and this pre-install preview in sync on upgrade.
// See ../docs/managed-memory.md#built-in-llamacpp.
import { closeSync, constants, existsSync, fstatSync, openSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { home } from './runtime-record.mjs';

export const modelPath = 'HINDSIGHT_API_LLAMACPP_MODEL_PATH';
export const defaultFile = 'google_gemma-4-E2B-it-Q4_K_M.gguf';
export const defaultRepo = 'bartowski/google_gemma-4-E2B-it-GGUF';
export const cachedFile = join(homedir(), '.hindsight', 'models', defaultFile);

export function ggufPath(value) {
  return value.startsWith('~/') ? join(homedir(), value.slice(2)) : resolve(home, value);
}

// Read just the GGUF magic bytes. Only Hindsight can test model compatibility.
// https://github.com/ggml-org/ggml/blob/1b7fc2e968acd728a254926a97e673ce375e0942/docs/gguf.md#file-structure
export function fileIssue(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const header = Buffer.alloc(4);
    if (fstatSync(fd).isFile() && readSync(fd, header) === 4 && header.toString() === 'GGUF') return;
    return 'Choose a GGUF model file. The selected file has no GGUF header.';
  } catch (error) {
    return error.code === 'ENOENT' ? 'GGUF file not found. Check the path and any external drive.' :
      'Cannot read this GGUF file. Check the path and file permissions.';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Absent means the owner still needs to choose. Hindsight treats an
// explicitly empty setting as permission to use its first-use download.
export function builtInModel() {
  const selected = process.env[modelPath];
  if (selected === undefined)
    return { issue: 'Choose a GGUF file or approve Hindsight’s first-use download in guided setup.' };
  const file = selected ? ggufPath(selected) : cachedFile;
  if (!selected && !existsSync(file))
    return { message: 'Hindsight downloads ' + defaultFile + ' from ' + defaultRepo + ' on first use for generation.' };
  const issue = fileIssue(file);
  return issue ? { issue } : { message: 'Hindsight will use an existing GGUF file for generation. No generation download is needed.' };
}

// Match huggingface_hub's linked-file metadata. The redirect body size is
// unrelated to the model. Never follow a redirect or send account credentials.
export async function defaultBytes(signal) {
  const endpoint = process.env.HF_ENDPOINT?.replace(/\/+$/, '');
  if (endpoint && endpoint !== 'https://huggingface.co' ||
      /^(1|true|yes|on)$/i.test(process.env.HF_HUB_OFFLINE || process.env.TRANSFORMERS_OFFLINE)) return;
  const response = await fetch('https://huggingface.co/' + defaultRepo + '/resolve/main/' + defaultFile, {
    method: 'HEAD', redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (response.status !== 302 && !response.ok) return;
  const bytes = Number(response.headers.get('x-linked-size'));
  if (Number.isSafeInteger(bytes) && bytes > 0) return bytes;
}
