import { eventHistory } from './event-history.mjs';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { transaction } from './transaction.mjs';
import { destinationBindings } from './bindings.mjs';
import { sameRecipient, destinationReference } from './destination.mjs';

// The old queue remains attached to old jobs; do not rewrite attempts or native retries.
export const notificationQueue = 'jobber.notification';
export const backgroundNotificationQueue = 'jobber.notification.background';
export function notificationOwnerQueue(destination) {
  if (destination?.kind === 'mcp-events') return null;
  return destination?.kind === 'claude'
    ? 'jobber.notification.claude.' + destinationReference(destination).slice('destination:'.length)
    : backgroundNotificationQueue;
}
export const recoveryQueue = 'jobber.notification.recovery';
const original = row => ({
  id: row.id, created_at: row.created_at.toISOString(), message: row.content.message,
  findings: row.content.findings, origin: row.origin, destination: row.destination,
  queue_job_id: row.queue_job_id, queue_name: row.queue_name,
  routing: { state: row.routing_state, reason: row.routing_reason, requested_destination_ref: row.requested_destination_ref },
  destination_ref: row.destination_ref,
});

/** Same-database transactional outbox. pg-boss owns jobs, claims and settlement. See README.md. */
export function notificationStore({ pool, boss }) {
  const destinations = destinationBindings(pool);
  const history = eventHistory({ pool, original });
  const record = (client, attemptId, kind, details) => client.query(`INSERT INTO jobber_notification.events
    (attempt_id,kind,details) VALUES ($1,$2,$3::jsonb)`, [attemptId, kind, JSON.stringify(details)]);
  async function view(client, row) {
    // Read delivery state and receipts in one statement snapshot, including during dispatch.
    const { rows: [saved] } = await client.query(`SELECT o.*, COALESCE((
      SELECT jsonb_agg(to_jsonb(evidence)-'sequence' ORDER BY evidence.sequence) FROM (
        SELECT a.id AS attempt_id,a.job_id,a.retry_count,e.sequence,e.kind,e.at,e.details
        FROM jobber_notification.attempts a JOIN jobber_notification.events e ON e.attempt_id=a.id
        WHERE a.notification_id=o.id
      ) evidence), '[]'::jsonb) AS events FROM jobber_notification.originals o WHERE o.id=$1`, [row.id]);
    const events = saved.events;
    return { ...original(saved), custody: 'persisted', delivery: saved.delivery,
      ...(saved.routing_state === 'selected' && saved.destination?.kind === 'mcp-events' ? await history.details(client, saved.id) : {}),
      host_evidence: events.filter(event => event.kind === 'accepted').flatMap(event => event.details),
      attempts: events.map(event => ({ ...event, at: new Date(event.at).toISOString() })) };
  }
  const locked = async (client, id) => {
    const { rows: [row] } = await client.query('SELECT * FROM jobber_notification.originals WHERE id=$1 FOR UPDATE', [id]);
    if (!row) throw new Error(`Notification ${id} is missing.`);
    return row;
  };
  return {
    events: history, destinations,
    async initialize() {
      // Startup prepares storage before consumers. A new index name upgrades existing
      // installations atomically; IF NOT EXISTS cannot change the old predicate. See README.md.
      await transaction(pool, client => client.query(`CREATE SCHEMA IF NOT EXISTS jobber_notification;
        CREATE TABLE IF NOT EXISTS jobber_notification.originals (
          id uuid PRIMARY KEY, session_id text NOT NULL, turn_id text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          content jsonb NOT NULL, origin jsonb NOT NULL, destination jsonb NOT NULL,
          queue_job_id uuid, delivery text NOT NULL DEFAULT 'pending', current_attempt uuid,
          UNIQUE(session_id,turn_id)
        );
        CREATE TABLE IF NOT EXISTS jobber_notification.calls (
          notification_id uuid NOT NULL REFERENCES jobber_notification.originals(id),
          call_id text NOT NULL, observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          PRIMARY KEY(notification_id,call_id)
        );
        CREATE TABLE IF NOT EXISTS jobber_notification.attempts (
          id uuid PRIMARY KEY,notification_id uuid NOT NULL REFERENCES jobber_notification.originals(id),
          job_id uuid NOT NULL,retry_count integer NOT NULL,boundary jsonb,
          created_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE TABLE IF NOT EXISTS jobber_notification.events (
          sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          attempt_id uuid NOT NULL REFERENCES jobber_notification.attempts(id),
          kind text NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),details jsonb NOT NULL
        );
        ALTER TABLE jobber_notification.originals ALTER COLUMN destination DROP NOT NULL;
        ALTER TABLE jobber_notification.originals ADD COLUMN IF NOT EXISTS routing_state text NOT NULL DEFAULT 'selected';
        ALTER TABLE jobber_notification.originals ADD COLUMN IF NOT EXISTS routing_reason jsonb;
        ALTER TABLE jobber_notification.originals ADD COLUMN IF NOT EXISTS requested_destination_ref text;
        ALTER TABLE jobber_notification.originals ADD COLUMN IF NOT EXISTS destination_ref text;
        ALTER TABLE jobber_notification.originals ADD COLUMN IF NOT EXISTS queue_name text;
        UPDATE jobber_notification.originals SET queue_name='jobber.notification'
          WHERE routing_state='selected' AND destination->>'kind'<>'mcp-events' AND queue_name IS NULL;
        CREATE INDEX IF NOT EXISTS notification_pending_v3 ON jobber_notification.originals(id)
          WHERE routing_state='selected' AND delivery NOT IN ('accepted','published');
        DROP INDEX IF EXISTS jobber_notification.notification_pending_v2;
        DROP INDEX IF EXISTS jobber_notification.notification_pending;
        CREATE INDEX IF NOT EXISTS notification_attempts ON jobber_notification.attempts(notification_id);
        CREATE INDEX IF NOT EXISTS notification_events ON jobber_notification.events(attempt_id,sequence);`));
      await history.initialize();
      await destinations.initialize();
      let after = null;
      for (;;) {
        const { rows } = await pool.query(`SELECT id,destination FROM jobber_notification.originals
          WHERE routing_state='selected' AND destination_ref IS NULL AND ($1::uuid IS NULL OR id>$1)
          ORDER BY id LIMIT 100`, [after]);
        if (!rows.length) break;
        const references = rows.map(row => ({ id: row.id, destination_ref: destinationReference(row.destination) }));
        await pool.query(`UPDATE jobber_notification.originals o SET destination_ref=patch.destination_ref
          FROM jsonb_to_recordset($1::jsonb) AS patch(id uuid,destination_ref text)
          WHERE o.id=patch.id AND o.destination_ref IS NULL`, [JSON.stringify(references)]);
        after = rows.at(-1).id;
      }
      await pool.query(`CREATE INDEX IF NOT EXISTS notification_accepted_destination ON jobber_notification.originals
        (destination_ref,created_at DESC,id DESC) WHERE delivery='accepted'`);
      await boss.createQueue(backgroundNotificationQueue, { policy: 'exclusive' });
      await boss.createQueue(notificationQueue, { policy: 'exclusive' });
      await boss.createQueue(recoveryQueue, { policy: 'exclusive' });
    },
    async persist({ message, findings, origin, destination, destinationRef, resolveDestination, blocker, prepareRouting }) {
      // Custody commits before application routing. An interrupted selection stays blocked;
      // retries return that original rather than silently releasing a backlog after edits.
      const captured = await transaction(pool, async client => {
        const content = { message, findings };
        const inserted = await client.query(`INSERT INTO jobber_notification.originals
          (id,session_id,turn_id,content,origin,destination,routing_state,routing_reason,requested_destination_ref,delivery)
          VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,NULL,'unresolved',$6::jsonb,$7,'blocked')
          ON CONFLICT (session_id,turn_id) DO NOTHING RETURNING *`,
          [randomUUID(), origin.session_id, origin.turn_id, JSON.stringify(content), JSON.stringify(origin),
            JSON.stringify({ code: 'routing_incomplete', message: 'Original retained; destination selection has not completed.' }), destinationRef ?? null]);
        let row = inserted.rows[0];
        if (!row) {
          const existing = await client.query('SELECT * FROM jobber_notification.originals WHERE session_id=$1 AND turn_id=$2',
            [origin.session_id, origin.turn_id]);
          row = existing.rows[0];
          if (!row) throw new Error('The original notification could not be read after its identity conflict.');
          if (!isDeepStrictEqual(row.content, content))
            throw new Error(`Notification ${row.id} already contains this turn's finished update. Read it before authoring a correction in a later turn.`);
        }
        await client.query(`INSERT INTO jobber_notification.calls(notification_id,call_id) VALUES ($1,$2)
          ON CONFLICT DO NOTHING`, [row.id, origin.call_id]);
        return { id: row.id, created: inserted.rowCount > 0 };
      });
      if (!captured.created) return this.get({ id: captured.id });
      let selected, reason = blocker;
      if (!reason) {
        try {
          const prepared = prepareRouting ? await prepareRouting() : {};
          reason = prepared.blocker;
          if (!reason) selected = resolveDestination ? await resolveDestination(prepared.destinationRef ?? destinationRef) : destination;
          if (!selected && !reason) reason = { code: 'destination_missing', message: 'Original retained but unsent. Inspect established notification destinations and select one for a new update.' };
        } catch (error) {
          reason = { code: 'destination_unavailable', message: error.message };
        }
      }
      if (reason) {
        await pool.query('UPDATE jobber_notification.originals SET routing_reason=$2::jsonb WHERE id=$1', [captured.id, JSON.stringify(reason)]);
        return this.get({ id: captured.id });
      }
      try {
        const selectedQueue = notificationOwnerQueue(selected);
        if (selectedQueue) await boss.createQueue(selectedQueue, { policy: 'exclusive' });
        return await transaction(pool, async (client, db) => {
          const row = await locked(client, captured.id);
          await client.query(`UPDATE jobber_notification.originals SET destination=$2::jsonb,
            routing_state='selected',routing_reason=NULL,delivery='pending',destination_ref=$3 WHERE id=$1`, [row.id, JSON.stringify(selected), destinationReference(selected)]);
          row.destination = selected; row.routing_state = 'selected';
          if (selected.kind === 'mcp-events') await history.publish(client, row);
          else {
            const queueJobId = await boss.send(selectedQueue, { notificationId: row.id }, { db, singletonKey: row.id });
            if (queueJobId === null) throw new Error('The native notification queue did not accept the original.');
            await client.query('UPDATE jobber_notification.originals SET queue_job_id=$2,queue_name=$3 WHERE id=$1', [row.id, queueJobId, selectedQueue]);
          }
          return view(client, row);
        });
      } catch (error) {
        // Local custody survives a failed dispatch transaction; no external effect ran.
        error.message = `Notification ${captured.id} is retained but dispatch admission failed: ${error.message}`;
        throw error;
      }
    },
    async get({ id, sessionId, turnId }) {
      const { rows } = id === undefined
        ? await pool.query('SELECT * FROM jobber_notification.originals WHERE session_id=$1 AND turn_id=$2', [sessionId, turnId])
        : await pool.query('SELECT * FROM jobber_notification.originals WHERE id=$1', [id]);
      if (!rows.length) return null;
      const row = rows[0];
      return view(pool, row);
    },
    async consumerQueues(destination, event, recipients = [destination]) {
      const queue = notificationOwnerQueue(destination);
      if (!queue) return [];
      await boss.createQueue(queue, { policy: 'exclusive' });
      const queues = [queue];
      // A legacy queue is adopted only by its prior, still-configured single recipient.
      // Mixed/unconfigured legacy identities remain untouched for explicit repair.
      const { rows } = await pool.query(`SELECT DISTINCT destination FROM jobber_notification.originals
        WHERE queue_name=$1 AND routing_state='selected' AND delivery NOT IN ('accepted','published')`, [notificationQueue]);
      if (rows.length && recipients.some(item => rows.every(row => sameRecipient(row.destination, item)))) queues.push(notificationQueue);
      else if (rows.length) event?.('notification.legacy_queue_unclaimed', { queue: notificationQueue,
        reason: 'Legacy originals require their prior single authorized recipient. Jobs and attempts were left unchanged.' });
      return queues;
    },
    async latestAccepted({ destinationRef, before, authority, telegramMessageId }) {
      const destination = await destinations.resolve(destinationRef, authority);
      if (!destination) return null;
      const { rows: [row] } = await pool.query(`SELECT id FROM jobber_notification.originals o
        WHERE destination_ref=$1 AND delivery='accepted' AND created_at<=$2::timestamptz
          AND ($3::text IS NULL OR EXISTS (
            SELECT 1 FROM jobber_notification.events e
            WHERE e.attempt_id=o.current_attempt AND e.kind='telegram_part' AND e.details->>'messageId'=$3::text
          ))
        ORDER BY created_at DESC,id DESC LIMIT 1`, [destinationReference(destination),before,telegramMessageId ?? null]);
      return row ? this.get({ id: row.id }) : null;
    },
    async begin(job) {
      return transaction(pool, async client => {
        const row = await locked(client, job.data.notificationId);
        if (row.routing_state !== 'selected' || ['accepted','published'].includes(row.delivery))
          return { original: original(row), delivery: row.delivery };
        if (job.name !== row.queue_name || job.id !== row.queue_job_id)
          throw new Error('Native job does not own this retained notification. Its queue and original remain unchanged.');
        if (row.delivery === 'uncertain') {
          const { rows: [attempt] } = await client.query('SELECT * FROM jobber_notification.attempts WHERE id=$1', [row.current_attempt]);
          if (!attempt) throw new Error('Uncertain notification has no retained attempt.');
          return { original: original(row), delivery: row.delivery, attempt };
        }
        const { rows: [attempt] } = await client.query(`INSERT INTO jobber_notification.attempts(id,notification_id,job_id,retry_count)
          VALUES ($1,$2,$3,$4) RETURNING *`, [randomUUID(), row.id, job.id, job.retryCount]);
        await client.query('UPDATE jobber_notification.originals SET current_attempt=$2 WHERE id=$1', [row.id, attempt.id]);
        await record(client, attempt.id, 'preparing', {});
        return { original: original(row), delivery: row.delivery, attempt };
      });
    },
    async submitting(id, attemptId, boundary) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.routing_state !== 'selected' || row.delivery !== 'pending' || row.current_attempt !== attemptId) return false;
        await client.query('UPDATE jobber_notification.attempts SET boundary=$2::jsonb WHERE id=$1', [attemptId, JSON.stringify(boundary)]);
        // Commit uncertainty BEFORE queue/add. An interrupted acknowledgment can only reconcile.
        await client.query("UPDATE jobber_notification.originals SET delivery='uncertain' WHERE id=$1", [id]);
        await record(client, attemptId, 'submitting', { boundary });
        return true;
      });
    },
    // Only the worker's current uncertain attempt can claim this literal reply.
    // A second HTTP request cannot dispatch after the first has crossed this boundary.
    async claimTerminal(id, attemptId, ownerId) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.routing_state !== 'selected' || row.delivery !== 'uncertain' || row.current_attempt !== attemptId
            || row.destination?.kind !== 'terminal' || row.destination.ownerId !== ownerId
            || row.destination_ref !== destinationReference(row.destination)) return null;
        const { rowCount } = await client.query(`UPDATE jobber_notification.attempts a
          SET boundary=boundary || '{"claimed":true}'::jsonb FROM jobber_notification.terminal_sessions t
          WHERE a.id=$1 AND a.notification_id=$2 AND a.boundary->>'kind'='terminal'
          AND NOT (a.boundary ? 'claimed') AND t.destination_ref=$3 AND t.owner_id=$4 AND t.session_id=$5 AND NOT t.ended`,
          [attemptId, id, row.destination_ref, ownerId, row.destination.sessionId]);
        if (!rowCount) return null;
        return { sessionId: row.destination.sessionId, message: row.content.message };
      });
    },
    async terminalAdmission(id, attemptId, receipt) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.delivery !== 'uncertain' || row.current_attempt !== attemptId || receipt.sessionId !== row.destination.sessionId)
          throw new Error('Terminal admission belongs to a different session or attempt.');
        await client.query('UPDATE jobber_notification.attempts SET boundary=boundary || $2::jsonb WHERE id=$1',
          [attemptId, JSON.stringify(receipt)]);
        await record(client, attemptId, 'terminal_admitted', receipt);
      });
    },
    async telegramPart(id, attemptId, receipt) {
      await transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.delivery !== 'uncertain' || row.current_attempt !== attemptId || row.destination?.kind !== 'telegram')
          throw new Error('Telegram receipt belongs to a different submission.');
        await record(client, attemptId, 'telegram_part', receipt);
      });
    },
    async telegramParts(attemptId) {
      const { rows } = await pool.query(`SELECT count(*)::integer AS total FROM jobber_notification.events
        WHERE attempt_id=$1 AND kind='telegram_part'`, [attemptId]);
      return rows[0].total;
    },
    async accepted(id, attemptId, evidence) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.routing_state !== 'selected' || row.current_attempt !== attemptId) throw new Error('Host receipt belongs to an unexpected notification attempt.');
        await record(client, attemptId, 'accepted', evidence);
        await client.query("UPDATE jobber_notification.originals SET delivery='accepted' WHERE id=$1", [id]);
      });
    },
    async failed(id, attemptId, error, definitelyUnsent) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        await record(client, attemptId, 'failed', { name: error.name, message: error.message,
          ...(error.code ? { code: error.code } : {}), definitelyUnsent,
          ...(error.nativeEvidence === undefined ? {} : { nativeEvidence: error.nativeEvidence }) });
        if (row.routing_state === 'selected' && row.current_attempt === attemptId && row.delivery !== 'accepted' && definitelyUnsent)
          await client.query("UPDATE jobber_notification.originals SET delivery='pending' WHERE id=$1", [id]);
      });
    },
    /** Claude has no native receipt. Keep uncertainty until its client calls the confirmation tool. */
    async emittingChannel({ id, attemptId, destination, connectionId }) {
      return transaction(pool, async client => {
        const row = await locked(client, id);
        if (row.routing_state !== 'selected' || !sameRecipient(row.destination, destination))
          throw new Error('This original belongs to another destination. Restore its selected recipient before replay.');
        if (row.delivery === 'accepted') return false;
        if (row.current_attempt !== attemptId) throw new Error('Channel delivery belongs to a superseded attempt.');
        const { rows: [attempt] } = await client.query('SELECT boundary FROM jobber_notification.attempts WHERE id=$1', [attemptId]);
        if (attempt.boundary?.connectionId === connectionId) return false;
        const boundary = { kind: 'claude', connectionId };
        await client.query('UPDATE jobber_notification.attempts SET boundary=$2::jsonb WHERE id=$1', [attemptId, JSON.stringify(boundary)]);
        await client.query("UPDATE jobber_notification.originals SET delivery='uncertain' WHERE id=$1", [id]);
        await record(client, attemptId, 'channel_emitting', boundary);
        return true;
      });
    },
    async confirmChannel({ id, attemptId, destination, connectionId, client: clientInfo }) {
      return transaction(pool, async client => {
        const { rows: [row] } = await client.query('SELECT * FROM jobber_notification.originals WHERE id=$1 FOR UPDATE', [id]);
        const conflict = () => Object.assign(new Error('This confirmation does not match an event sent to this channel. Copy both IDs from the received event.'), { code: 'NOTIFICATION_CONFIRMATION_CONFLICT' });
        if (!row || row.routing_state !== 'selected' || !sameRecipient(row.destination, destination) || row.current_attempt !== attemptId) throw conflict();
        const { rows: [attempt] } = await client.query('SELECT boundary FROM jobber_notification.attempts WHERE id=$1', [attemptId]);
        if (attempt?.boundary?.connectionId !== connectionId) throw conflict();
        const evidence = { confirmation: 'client_reported_processing', channel: 'claude',
          sessionId: destination.sessionId, connectionId, client: clientInfo };
        if (row.delivery !== 'accepted') {
          await record(client, attemptId, 'accepted', [evidence]);
          await client.query("UPDATE jobber_notification.originals SET delivery='accepted' WHERE id=$1", [id]);
        }
        return { notification_id: id, attempt_id: attemptId, ...evidence };
      });
    },
    async recover() {
      const result = { pending: 0, retried: 0, replaced: 0, cancelled: 0 };
      let after = null;
      // Keyset pages bound working memory; every pending identity is visited, with no backlog cap.
      for (;;) {
        const { rows } = await pool.query(`SELECT id FROM jobber_notification.originals
          WHERE routing_state='selected' AND delivery NOT IN ('accepted','published') AND ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 100`, [after]);
        if (!rows.length) return result;
        for (const { id } of rows) await transaction(pool, async (client, db) => {
          // Recovery needs only disposition/job identity. Keep the same lock without
          // transferring or decoding the retained original body on every tick.
          const { rows: [row] } = await client.query(`SELECT routing_state,delivery,queue_job_id,queue_name
            FROM jobber_notification.originals WHERE id=$1 FOR UPDATE`, [id]);
          if (!row) throw new Error(`Notification ${id} is missing.`);
          if (row.routing_state !== 'selected' || ['accepted','published'].includes(row.delivery)) return;
          result.pending++;
          const [job] = await boss.findJobs(row.queue_name, { id: row.queue_job_id, db });
          if (job?.state === 'failed') {
            const retried = await boss.retry(row.queue_name, job.id, { db });
            result.retried += retried.affected;
          } else if (!job || job.state === 'completed') {
            const next = await boss.send(row.queue_name, { notificationId: id }, { db, singletonKey: id });
            if (next === null) throw new Error(`Native queue did not admit recovery for ${id}.`);
            await client.query('UPDATE jobber_notification.originals SET queue_job_id=$2 WHERE id=$1', [id, next]);
            result.replaced++;
          } else if (job.state === 'cancelled') result.cancelled++;
        });
        after = rows.at(-1).id;
      }
    },
  };
}
