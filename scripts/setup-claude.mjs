import { mcpAccess } from './assistant-access.mjs';
import { registerClaude } from './claude-registration.mjs';

// Explicit standalone approval. Never read client settings or Jobber’s .env.
const verify = mcpAccess();
const entry = await verify();
if (!entry) throw new Error('No running local Jobber verified for this application and home. Start Jobber and check npm run status and MCP access.');
const result = await registerClaude(process.env, entry);
if (result !== 'saved') {
  console.error(result === 'unavailable'
    ? 'Use Claude Code 2.1.327 or later in a private terminal outside Claude.'
    : 'Could not confirm the user registration. Check jobber in Claude Code privately before retrying.');
  process.exitCode = 1;
} else console.log('Jobber added to Claude Code.');
