import { randomUUID } from 'node:crypto';
import channel from '../channels/schedules';
import { localAuthentication, localUsername } from './local-auth';
import { notificationSetting, type NotificationSetting } from './task-notification';
import { defineSchedule } from 'eve/schedules';
import { config, requiredEnvironment } from './config';
import { ensureKnowledgeBank, knowledgeBank, listEvidence, saveEvidence } from './knowledge';

interface SearchSchedule {
  name: string;
  cron: string;
  timezone: string;
  intent: string;
  notification?: NotificationSetting;
}

// The user authors this native definition in their persistent Eve project.
// No definition is registered until they add a file under agent/schedules/.
export function defineSearchSchedule({ name, cron, timezone, intent, notification = { mode: 'dynamic' } }: SearchSchedule) {
  for (const [field, value] of Object.entries({ name, cron, timezone, intent })) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`Set ${field} in your native search schedule definition.`);
    }
  }
  const selected = notificationSetting.parse(notification);
  return defineSchedule({
    cron,
    timezone,
    async run({ to }) {
      const startedAt = new Date().toISOString();
      const bank = knowledgeBank();
      const signal = new AbortController().signal;
      await ensureKnowledgeBank(bank, signal);
      // Keep the existing local principal using the same public authenticator.
      // Fixed handler labels are not native schedule IDs; native provenance remains
      // on ctx.session.schedule. Each run starts a fresh session as before.
      const auth = await localAuthentication(new Request('http://127.0.0.1/', { headers: {
        authorization: `Basic ${Buffer.from(`${localUsername}:${requiredEnvironment('JOBBER_CONNECTION_PASSWORD')}`).toString('base64')}`,
      } }));
      if (!auth) throw new Error('The local scheduled-search identity could not be authenticated.');
      const delivery = await to(channel, { inbox: randomUUID(), notification: selected, provenance: { source: 'fixed' } })
        .send(intent, { auth, title: name });
      console.info(JSON.stringify({ event: 'scheduled-search.admitted', schedule: name,
        started_at: startedAt, session_id: delivery.sessionId, delivery_id: delivery.deliveryId }));
      const result = await delivery.result();
      const settledAt = new Date().toISOString();
      const createdEvidence = [];
      let offset: number | null = 0;
      do {
        const page = await listEvidence(bank, { limit: 500, offset, tags: [`session:${result.sessionId}`] }, signal);
        for (const document of page.documents) createdEvidence.push({
          document_id: document.document_id, status: document.status, tags: document.tags,
        });
        offset = page.next_offset;
      } while (offset !== null);
      const record = {
        kind: 'scheduled-search-result', schedule: name, cron, timezone, search_intent: intent,
        started_at: startedAt, settled_at: settledAt, session_id: result.sessionId, delivery_id: result.deliveryId,
        destination: { knowledge_bank: bank, namespace: config.memory.namespace, scope: config.memory.scope },
        status: result.status, outcome: result.outcome, session_ended: result.sessionEnded,
        reply: result.reply ?? null, data: result.data ?? null, interactions: result.interactions,
        ...(result.status === 'failed' ? { error: result.error } : {}),
        created_evidence: createdEvidence,
      };
      const documentId = await saveEvidence(bank, 'scheduled-search-result', record, signal,
        [`schedule:${name}`, `status:${result.status}`, `delivery:${result.deliveryId}`]);
      console.info(JSON.stringify({ event: 'scheduled-search.retained', schedule: name,
        session_id: result.sessionId, delivery_id: result.deliveryId, document_id: documentId,
        status: result.status, outcome: result.outcome, settled_at: settledAt }));
      if (result.status === 'failed') {
        throw new Error(`Scheduled search ${name} failed. Read saved evidence ${documentId}.`, { cause: result.error });
      }
    },
  });
}
