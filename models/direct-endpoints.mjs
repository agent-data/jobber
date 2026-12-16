// Public bases in the installed AI SDK providers. See docs/model-controls.md.
export const directBases = { openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com/v1' };

export function publicBase(provider, base) {
  if (base === undefined) return true;
  const url = base.replace(/\/$/, '');
  return url === directBases[provider] || (provider === 'anthropic' && url === 'https://api.anthropic.com');
}
