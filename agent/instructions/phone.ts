import { isChannel } from 'eve/channels';
import { defineDynamic, defineInstructions } from 'eve/instructions';
import linq from '../channels/linq';

// Eve applies this system addition to the authored Linq channel before ordinary model calls.
// The shared prompt remains first. See ../../docs/phone-presentation.md for contracts and limits.
const phoneReply = defineInstructions({
  role: 'system',
  content: `# Reply in a phone conversation

The user reads this conversation in iMessage or SMS. Write replies that are easy to scan on a phone.

Aim for 25–50 words per reply. Use fewer words when they are sufficient. Use short paragraphs and complete sentences.

Keep context, qualifications, and links that the user needs to understand and act on the answer. Offer further detail when useful. Provide more detail when the user requests it or a decision requires it. These replies can exceed the usual target.

The user cannot see your tool calls. Before work that may take a while, briefly explain what you plan to do and why. During longer work, provide useful updates when you learn something meaningful, change your approach, or encounter a delay or blocker. Explain what this means for the user and what happens next. Keep each update in one short paragraph. Describe progress in ordinary language, with enough context to make the update useful.`,
});

export default defineDynamic((ctx) => isChannel(ctx.channel, linq) ? phoneReply : null);
