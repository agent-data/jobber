import { destinationReference } from './destination.mjs';
import { randomUUID } from 'node:crypto';

/** Durable Events history beside the original outbox. See EVENTS.md for ordering and custody. */
export function eventHistory({ pool, original }) {
  return {
    async initialize() {
      await pool.query(`CREATE TABLE IF NOT EXISTS jobber_notification.publication_head (
        singleton boolean PRIMARY KEY CHECK(singleton), store_id uuid NOT NULL, position bigint NOT NULL
      );
      INSERT INTO jobber_notification.publication_head VALUES (true, '${randomUUID()}', 0) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS jobber_notification.publications (
        position bigint PRIMARY KEY, notification_id uuid UNIQUE NOT NULL REFERENCES jobber_notification.originals(id),
        destination_id text NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notification_publication_destination ON jobber_notification.publications(destination_id,position);
      CREATE TABLE IF NOT EXISTS jobber_notification.streams (
        id uuid PRIMARY KEY,destination_id text NOT NULL,requested_cursor text,started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        ended_at timestamptz,error jsonb
      );
      CREATE TABLE IF NOT EXISTS jobber_notification.stream_writes (
        id uuid PRIMARY KEY,stream_id uuid NOT NULL REFERENCES jobber_notification.streams(id),
        notification_id uuid NOT NULL REFERENCES jobber_notification.originals(id),position bigint NOT NULL,
        started_at timestamptz NOT NULL DEFAULT clock_timestamp(),write_resolved_at timestamptz,error jsonb
      );
      CREATE INDEX IF NOT EXISTS notification_stream_evidence ON jobber_notification.stream_writes(notification_id,started_at);`);
    },
    async publish(client, row) {
      if (row.routing_state !== 'selected' || row.destination?.kind !== 'mcp-events')
        throw new Error('Only a selected Events original can be published.');
      // UPDATE's row lock remains held until the original's transaction commits or rolls back.
      const { rows: [head] } = await client.query('UPDATE jobber_notification.publication_head SET position=position+1 RETURNING position');
      await client.query('INSERT INTO jobber_notification.publications VALUES ($1,$2,$3)', [head.position,row.id,row.destination.destinationId]);
      await client.query("UPDATE jobber_notification.originals SET delivery='published' WHERE id=$1",[row.id]);
      await client.query("SELECT pg_notify('jobber_notification_publication','')");
    },
    async details(client, id) {
      const { rows: [publication] } = await client.query(`SELECT h.store_id AS "storeId",p.position
        FROM jobber_notification.publications p CROSS JOIN jobber_notification.publication_head h WHERE p.notification_id=$1`,[id]);
      const { rows: writes } = await client.query(`SELECT w.*,s.requested_cursor FROM jobber_notification.stream_writes w
        JOIN jobber_notification.streams s ON s.id=w.stream_id WHERE w.notification_id=$1 ORDER BY w.started_at,w.id`,[id]);
      return { publication, stream_evidence: writes.map(row => ({ ...row,
        started_at: row.started_at.toISOString(), write_resolved_at: row.write_resolved_at?.toISOString() ?? null,
      })) };
    },
    async head() {
      const { rows: [head] } = await pool.query('SELECT store_id AS "storeId",position FROM jobber_notification.publication_head');
      if (!head) throw new Error('MCP Events publication history is not initialized. Start the selected Jobber build first.');
      return head;
    },
    async page(destination, after, through) {
      const { rows } = await pool.query(`SELECT o.*,p.position FROM jobber_notification.publications p
        JOIN jobber_notification.originals o ON o.id=p.notification_id
        WHERE o.routing_state='selected' AND o.delivery='published' AND p.destination_id=$1 AND p.position>$2 AND p.position<=$3
          AND o.destination_ref=$4 ORDER BY p.position LIMIT 50`,
      [destination.destinationId,after,through,destinationReference(destination)]);
      return rows.map(row => ({ ...original(row),position:row.position }));
    },
    async hasOlder(destination, after, through, floor) {
      const { rows: [row] } = await pool.query(`SELECT EXISTS(SELECT 1 FROM jobber_notification.publications p
        JOIN jobber_notification.originals o ON o.id=p.notification_id WHERE o.routing_state='selected' AND o.delivery='published' AND p.destination_id=$1
        AND p.position>$2 AND p.position<=$3 AND o.created_at<$4::timestamptz AND o.destination_ref=$5) AS found`,
      [destination.destinationId,after,through,floor,destinationReference(destination)]);
      return row.found;
    },
    async openStream(destination, cursor) {
      const id=randomUUID();
      await pool.query('INSERT INTO jobber_notification.streams(id,destination_id,requested_cursor) VALUES($1,$2,$3)',[id,destination.destinationId,cursor ?? null]);
      return id;
    },
    async closeStream(id, error) {
      await pool.query('UPDATE jobber_notification.streams SET ended_at=clock_timestamp(),error=$2::jsonb WHERE id=$1',
        [id,error ? JSON.stringify({name:error.name,message:error.message}) : null]);
    },
    async startWrite(streamId, row) {
      const id=randomUUID();
      await pool.query('INSERT INTO jobber_notification.stream_writes(id,stream_id,notification_id,position) VALUES($1,$2,$3,$4)',[id,streamId,row.id,row.position]);
      return id;
    },
    async finishWrite(id, error) {
      await pool.query(`UPDATE jobber_notification.stream_writes SET write_resolved_at=CASE WHEN $2::jsonb IS NULL
        THEN clock_timestamp() ELSE NULL END,error=$2::jsonb WHERE id=$1`,[id,error ? JSON.stringify({name:error.name,message:error.message}) : null]);
    },
  };
}
