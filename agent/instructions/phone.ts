import { isChannel } from 'eve/channels';
import { defineDynamic, defineInstructions, type SessionFrame } from 'eve/instructions';
import linq from '../channels/linq';
import { managedPhoneRegistration } from '../../scripts/channel-registrations.mjs';

// The shared prompt stays first on each ordinary model call. See ../../docs/phone-presentation.md.
const phoneReply = defineInstructions({
  role: 'system',
  content: `# Reply in a phone conversation

The user reads this conversation in iMessage, SMS or Telegram. Write replies that are easy to scan on a phone. Answer quick questions directly.

Aim for 25–50 words per reply. Use fewer words when they are sufficient. Use short paragraphs and complete sentences.

Keep context, qualifications, and links that the user needs to understand and act on the answer. Show the full URL in plain text so the user can open it. Offer further detail when useful. Provide more detail when the user requests it or a decision requires it. These replies can exceed the usual target.

The user cannot see your tool calls. Before work that may take a while, briefly explain what you plan to do and why. During longer work, provide useful updates when you learn something meaningful, change your approach, or encounter a delay or blocker. Explain what this means for the user and what happens next. Keep each update in one short paragraph. Describe progress in ordinary language. Keep raw tool inputs and results, credentials and private reasoning out of messages. Finish with the answer.`,
});

export function phoneInstructions(ctx: Pick<SessionFrame, 'channel' | 'session'>) {
  if (ctx.session.schedule || ctx.session.parent) return null;
  if (isChannel(ctx.channel, linq)) return phoneReply;
  // Generated lines and bots have their own Eve identities and no fixed import.
  const { kind } = ctx.channel;
  return kind.startsWith('channel:') && managedPhoneRegistration(kind.slice('channel:'.length)) ? phoneReply : null;
}

export default defineDynamic(phoneInstructions);
