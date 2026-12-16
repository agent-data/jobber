import { defineAgent } from 'eve';
import { modelConfiguration } from '../../lib/models';

export default defineAgent({
  description: 'Assess a supplied source posting against the supplied user context. Explain relevance, supporting evidence, conflicts, and unresolved questions.',
  ...modelConfiguration('deep'),
  tool: false,
});
