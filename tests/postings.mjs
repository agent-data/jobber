import { registerHooks } from 'node:module';
import { extname } from 'node:path';

export async function loadPostings() {
  // Node strips TypeScript. Resolve the authored extensionless relative imports.
  const agentRoot = new URL('../agent/', import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.startsWith(agentRoot) && specifier.startsWith('.') && !extname(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    return await import('../agent/lib/postings.ts');
  } finally {
    hooks.deregister();
  }
}
