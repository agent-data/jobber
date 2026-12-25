import { createHash, randomBytes } from 'node:crypto';
import { destinationReference } from './destination.mjs';

const scope = account => [account.registration, account.id, account.telegram.botId];
const digest = code => createHash('sha256').update(code).digest('hex');
const toDestination = row => ({
  kind: 'telegram', registration: row.registration, connectionId: row.connection_id,
  botId: row.bot_id, ownerId: row.owner_id, chatId: row.chat_id, ...(row.thread_id && {threadId: row.thread_id}),
});

export function telegramBindings(pool) {
  return {
    async initialize() {
      await pool.query(`CREATE TABLE IF NOT EXISTS jobber_notification.telegram_pairing (
        registration text PRIMARY KEY, connection_id text NOT NULL, bot_id text NOT NULL,
        digest text NOT NULL, expires timestamptz NOT NULL, owner_id text, chat_id text, thread_id text, username text
      );
      CREATE TABLE IF NOT EXISTS jobber_notification.telegram_destinations (
        destination_ref text PRIMARY KEY, registration text NOT NULL, connection_id text NOT NULL, bot_id text NOT NULL,
        owner_id text NOT NULL, chat_id text NOT NULL, thread_id text, confirmed timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE INDEX IF NOT EXISTS telegram_access ON jobber_notification.telegram_destinations
        (registration,connection_id,bot_id,owner_id,chat_id);`);
    },
    // One active link per registration. A conflicting writer locks the row,
    // checks expiry and returns nothing if the original attempt is still live.
    // https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT
    async issue(account) {
      const code = 'jobber_' + randomBytes(24).toString('base64url');
      const hash = digest(code);
      const { rows } = await pool.query(`INSERT INTO jobber_notification.telegram_pairing AS active
        (registration,connection_id,bot_id,digest,expires) VALUES ($1,$2,$3,$4,clock_timestamp()+interval '5 minutes')
        ON CONFLICT(registration) DO UPDATE SET connection_id=$2,bot_id=$3,digest=$4,expires=EXCLUDED.expires,
          owner_id=NULL,chat_id=NULL,thread_id=NULL,username=NULL
          WHERE active.expires<=clock_timestamp() RETURNING registration`, [...scope(account),hash]);
      if (!rows.length) return;
      return { hash, link: 'https://t.me/' + account.telegram.username + '?start=' + code };
    },
    // PostgreSQL rechecks the predicate under competing claims. A duplicate
    // cannot replace the first claimant. No raw payload or link is persisted.
    // https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED
    async claim(account, code, sender, chat, topic, username) {
      const result = await pool.query(`UPDATE jobber_notification.telegram_pairing
        SET owner_id=$5,chat_id=$6,thread_id=$7,username=$8
        WHERE registration=$1 AND connection_id=$2 AND bot_id=$3 AND digest=$4
          AND owner_id IS NULL AND expires>clock_timestamp()`,
        [...scope(account),digest(code),sender,chat,topic,username]);
      return result.rowCount === 1;
    },
    async claimant(account, hash) {
      const { rows } = await pool.query(`SELECT * FROM jobber_notification.telegram_pairing
        WHERE registration=$1 AND connection_id=$2 AND bot_id=$3 AND digest=$4
          AND expires>clock_timestamp()`, [...scope(account),hash]);
      const row = rows[0];
      if (!row) return;
      if (!row.owner_id) return { waiting: true };
      return { destination: toDestination(row), username: row.username };
    },
    // One statement consumes the specific reviewed claim and binds its address.
    // https://www.postgresql.org/docs/18/queries-with.html#QUERIES-WITH-MODIFYING
    async confirm(account, hash, destination) {
      const result = await pool.query(`WITH claim AS (
        DELETE FROM jobber_notification.telegram_pairing
        WHERE registration=$1 AND connection_id=$2 AND bot_id=$3 AND digest=$4 AND expires>clock_timestamp()
          AND owner_id=$5 AND chat_id=$6 AND thread_id IS NOT DISTINCT FROM $7 RETURNING *)
        INSERT INTO jobber_notification.telegram_destinations
          (destination_ref,registration,connection_id,bot_id,owner_id,chat_id,thread_id)
          SELECT $8,registration,connection_id,bot_id,owner_id,chat_id,thread_id FROM claim
          ON CONFLICT(destination_ref) DO UPDATE SET confirmed=clock_timestamp()`,
        [...scope(account),hash,destination.ownerId,destination.chatId,destination.threadId,destinationReference(destination)]);
      return result.rowCount === 1;
    },
    async cancel(account, hash) {
      await pool.query(`DELETE FROM jobber_notification.telegram_pairing
        WHERE registration=$1 AND connection_id=$2 AND bot_id=$3 AND digest=$4`, [...scope(account),hash]);
    },
    async access(account, sender, chat, topic) {
      const { rows } = await pool.query(`SELECT destination_ref,thread_id FROM jobber_notification.telegram_destinations
        WHERE registration=$1 AND connection_id=$2 AND bot_id=$3 AND owner_id=$4 AND chat_id=$5`, [...scope(account),sender,chat]);
      return { allowed: !!rows.length, ref: rows.find(row => row.thread_id === (topic ?? null))?.destination_ref };
    },
    async list(connections, ref) {
      const active = new Map((connections ?? []).filter(item => item.telegram?.botId && item.registration)
        .map(item => [item.registration,item]));
      if (!active.size) return [];
      const { rows } = await pool.query(`SELECT * FROM jobber_notification.telegram_destinations
        WHERE registration=ANY($1::text[]) AND ($2::text IS NULL OR destination_ref=$2)`, [[...active.keys()],ref]);
      return rows.flatMap(row => {
        const item = active.get(row.registration);
        const destination = toDestination(row);
        if (item?.id !== row.connection_id || item.telegram.botId !== row.bot_id ||
            destinationReference(destination) !== row.destination_ref) return [];
        return [{ destination, confirmed: row.confirmed.toISOString() }];
      });
    },
  };
}
