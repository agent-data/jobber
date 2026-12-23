import { telegramBindings } from './telegram-bindings.mjs';
import { configuredDestinations, missingDestinationCredentials, destinationReference, notificationDestination, sameRecipient } from './destination.mjs';

/** Compact observations in the existing outbox database, never an independent access grant. */
export function destinationBindings(pool) {
  const telegram = telegramBindings(pool);
  const authorizedLinq = (destination, authority) => destination?.kind === 'linq'
    && authority.linq?.ownerId === destination.ownerId && authority.linq?.line === destination.line;
  const describe = (destination, evidence) => ({
    destination_ref: destinationReference(destination), kind: destination.kind,
    ...(destination.connectionId && { connection_id: destination.connectionId }),
    conversation_ref: destination.chatId ?? destination.sessionId ?? destination.threadId ?? destination.destinationId ?? destination.to,
    ...evidence, authorized: true, reachability: 'unknown',
    capabilities: { retained_original: true, provider_receipt: destination.kind === 'linq' ? 'not_yet_qualified' : 'adapter_specific' },
  });
  return {
    telegram,
    async initialize() {
      await telegram.initialize();
      await pool.query(`CREATE TABLE IF NOT EXISTS jobber_notification.terminal_sessions (
        destination_ref text PRIMARY KEY, owner_id text NOT NULL, session_id text NOT NULL UNIQUE,
        first_seen timestamptz NOT NULL DEFAULT clock_timestamp(), last_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
        source text NOT NULL, ended boolean NOT NULL DEFAULT false
      ); CREATE INDEX IF NOT EXISTS notification_terminal_owner ON jobber_notification.terminal_sessions(owner_id,last_seen DESC) WHERE NOT ended;
      CREATE TABLE IF NOT EXISTS jobber_notification.destinations (
        destination_ref text PRIMARY KEY, owner_id text NOT NULL, line text NOT NULL, chat_id text NOT NULL,
        first_verified_at timestamptz NOT NULL, first_evidence jsonb NOT NULL,
        last_observed_at timestamptz NOT NULL, last_evidence jsonb NOT NULL,
        UNIQUE(owner_id,line,chat_id)
      ); CREATE INDEX IF NOT EXISTS notification_destinations_enrollment ON jobber_notification.destinations(owner_id,line);`);
    },
    async observeTerminal(destination, source) {
      if (!['created', 'resumed', 'owner_message'].includes(source)) throw new Error('Unknown terminal observation.');
      const ref = destinationReference(destination);
      const result = await pool.query(`INSERT INTO jobber_notification.terminal_sessions
        (destination_ref,owner_id,session_id,source) VALUES ($1,$2,$3,$4)
        ON CONFLICT(destination_ref) DO UPDATE SET last_seen=clock_timestamp(),source=EXCLUDED.source
        WHERE NOT jobber_notification.terminal_sessions.ended`, [ref,destination.ownerId,destination.sessionId,source]);
      if (!result.rowCount) throw new Error('This terminal session has ended.');
      return ref;
    },
    async endTerminal(sessionId) {
      await pool.query('UPDATE jobber_notification.terminal_sessions SET ended=true WHERE session_id=$1', [sessionId]);
    },
    async terminal(destination, authority) {
      if (destination.ownerId !== authority.terminalOwner) return null;
      const { rows } = await pool.query(`SELECT ended FROM jobber_notification.terminal_sessions
        WHERE destination_ref=$1 AND owner_id=$2 AND session_id=$3`, [destinationReference(destination),destination.ownerId,destination.sessionId]);
      return rows[0] ?? null;
    },
    async observeLinq({ destination, authority, source, observedAt, messageId, protocol }) {
      destination = notificationDestination(destination);
      if (!authorizedLinq(destination, authority)) throw new Error('Verified conversation does not match the current built Linq enrollment.');
      if (!['verified_setup','admitted_inbound'].includes(source) || !messageId || !Number.isFinite(Date.parse(observedAt)))
        throw new Error('A verified setup or admitted inbound message and its observation time are required.');
      const ref = destinationReference(destination);
      const evidence = { source, message_id: messageId, ...(protocol ? { observed_protocol: protocol } : {}) };
      await pool.query(`INSERT INTO jobber_notification.destinations
        (destination_ref,owner_id,line,chat_id,first_verified_at,first_evidence,last_observed_at,last_evidence)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,$5,$6::jsonb) ON CONFLICT(destination_ref) DO UPDATE
        SET last_observed_at=EXCLUDED.last_observed_at,last_evidence=EXCLUDED.last_evidence
        WHERE EXCLUDED.last_observed_at>=jobber_notification.destinations.last_observed_at`,
        [ref,destination.ownerId,destination.line,destination.chatId,observedAt,JSON.stringify(evidence)]);
      return ref;
    },
    async recordLinqSetup(proof, authority) {
      const inbound = proof.inboundMessages?.find(message => message.chatId === proof.chatId
        && message.senderHandleId === proof.ownerId && message.isFromMe === false && message.senderIsMe === false);
      if (proof.isGroup !== false || proof.ownerPhoneMatches !== true || proof.ownerIsMe !== false
          || proof.receivingLineIsMe !== true || !inbound)
        throw new Error('Setup evidence must establish the intended owner, receiving line and actual inbound direct conversation.');
      return this.observeLinq({ destination: { kind:'linq',ownerId:proof.ownerId,line:proof.line,chatId:proof.chatId },
        authority,source:'verified_setup',observedAt:proof.observedAt,messageId:inbound.id,protocol:inbound.service });
    },
    async list(authority) {
      const result = [];
      for (const configured of configuredDestinations(authority)) {
        if (configured.kind === 'linq' || missingDestinationCredentials(configured).length) continue;
        result.push(describe(configured, { provenance: { source: 'configured_host' }, sender_configuration: 'configured', last_observed_at: null }));
      }
      for (const { destination, confirmed } of await telegram.list(authority.connections))
        result.push(describe(destination, { provenance: { source: 'private_pairing' }, confirmed_at: confirmed,
          thread_id: destination.threadId, sender_configuration: 'paired' }));
      if (authority.terminalOwner) {
        const { rows } = await pool.query(`SELECT session_id,first_seen,last_seen,source FROM jobber_notification.terminal_sessions
          WHERE owner_id=$1 AND NOT ended ORDER BY last_seen DESC,destination_ref`, [authority.terminalOwner]);
        for (const row of rows) result.push(describe({ kind: 'terminal', ownerId: authority.terminalOwner, sessionId: row.session_id }, {
          provenance: { source: 'authenticated_terminal' }, first_verified_at: row.first_seen.toISOString(),
          last_observed_at: row.last_seen.toISOString(), last_observation: { source: row.source }, sender_configuration: 'enrolled',
        }));
      }
      if (authority.linq) {
        const { rows } = await pool.query(`SELECT * FROM jobber_notification.destinations
          WHERE owner_id=$1 AND line=$2 ORDER BY last_observed_at DESC,destination_ref`, [authority.linq.ownerId,authority.linq.line]);
        for (const row of rows) result.push(describe({kind:'linq',ownerId:row.owner_id,line:row.line,chatId:row.chat_id}, {
          provenance: row.first_evidence, first_verified_at: row.first_verified_at.toISOString(),
          last_observed_at: row.last_observed_at.toISOString(), last_observation: row.last_evidence,
          sender_configuration: 'enrolled',
        }));
      }
      return result;
    },
    async resolve(ref, authority) {
      // Only the old explicitly configured destination remains an omitted-reference default.
      if (ref === undefined) {
        if (!authority.destination) return null;
        return this.validate(authority.destination, authority);
      }
      const configured = configuredDestinations(authority).find(item => destinationReference(item) === ref);
      if (configured) return this.validate(configured, authority);
      const [paired] = await telegram.list(authority.connections, ref);
      if (paired) return paired.destination;
      const { rows: [row] } = await pool.query('SELECT * FROM jobber_notification.destinations WHERE destination_ref=$1', [ref]);
      if (row) return this.validate({ kind:'linq',ownerId:row.owner_id,line:row.line,chatId:row.chat_id }, authority);
      if (authority.terminalOwner) {
        const { rows: [bound] } = await pool.query(`SELECT session_id FROM jobber_notification.terminal_sessions
          WHERE destination_ref=$1 AND owner_id=$2 AND NOT ended`, [ref,authority.terminalOwner]);
        if (bound) return { kind: 'terminal', ownerId: authority.terminalOwner, sessionId: bound.session_id };
      }
      throw new Error('Original retained but unsent. The requested destination is not established. Inspect list_notification_destinations and select an authorized reference for a new update.');
    },
    async validate(destination, authority) {
      if (destination?.kind === 'telegram') {
        const [paired] = await telegram.list(authority.connections, destinationReference(destination));
        if (!paired || !sameRecipient(destination, paired.destination))
          throw new Error('This Telegram chat is no longer paired with that bot. The original remains saved.');
        return paired.destination;
      }
      if (destination?.kind === 'terminal') {
        const bound = await this.terminal(destination, authority);
        if (!bound || bound.ended) throw new Error('This terminal session has ended or is unavailable. The original remains saved.');
        return destination;
      }
      if (destination?.kind !== 'linq') {
        const current = configuredDestinations(authority).find(item => sameRecipient(destination, item));
        if (!current) throw new Error('The selected recipient is not currently configured. Restore its exact recipient before retrying.');
        if (missingDestinationCredentials(current).length)
          throw new Error('The selected receiver needs credentials. Review setup in your private terminal before retrying.');
        return current;
      }
      if (!authorizedLinq(destination, authority)) throw new Error('The selected Linq recipient is no longer enrolled. Its original remains retained and will not be retargeted.');
      const { rows } = await pool.query('SELECT destination_ref FROM jobber_notification.destinations WHERE destination_ref=$1', [destinationReference(destination)]);
      if (!rows.length) throw new Error('No verified conversation binding exists for the selected Linq destination.');
      return destination;
    },
  };
}
