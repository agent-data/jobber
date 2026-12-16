/** A checked-out pg client has no pool idle-error listener. Own its connection error until
 * release, propagate it to the caller, and destroy the broken connection. See README.md. */
export async function transaction(pool, operation) {
  const client = await pool.connect();
  let connectionError, failure;
  const onError = error => { connectionError = error; };
  client.on('error', onError);
  try {
    await client.query('BEGIN');
    const result = await operation(client, { executeSql: (text, values) => client.query(text, values) });
    if (connectionError) throw connectionError;
    await client.query('COMMIT');
    if (connectionError) throw connectionError;
    return result;
  } catch (error) {
    failure = error;
    if (connectionError) throw new AggregateError([error, connectionError], 'Notification transaction lost its database connection. Read its retained result before repeating it.');
    try { await client.query('ROLLBACK'); }
    catch (rollbackError) { throw new AggregateError([error, rollbackError, ...(connectionError ? [connectionError] : [])], 'Notification transaction and rollback failed. Read its retained result before repeating it.'); }
    throw error;
  } finally {
    client.release(Boolean(failure || connectionError));
    client.removeListener('error', onError);
  }
}
