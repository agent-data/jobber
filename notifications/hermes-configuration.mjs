/** Hermes owns the route's fixed platform/chat/thread. See HERMES.md before setup. */
export function hermesDestination(value) {
  const fields = ['kind', 'webhookUrl', 'platform', 'chatId', 'threadId', 'secretEnv'];
  for (const field of Object.keys(value)) if (!fields.includes(field))
    throw new Error(`notifications.destination.${field} is not a supported Hermes setting. Supported fields: ${fields.join(', ')}.`);
  for (const field of fields.filter(field => !['kind', 'threadId'].includes(field))) {
    if (typeof value[field] !== 'string' || !value[field].trim())
      throw new Error(`notifications.destination.${field} is required for Hermes delivery.`);
  }
  if (value.threadId !== undefined && (typeof value.threadId !== 'string' || !value.threadId.trim()))
    throw new Error('notifications.destination.threadId must identify the selected topic when supplied.');
  hermesEndpoint(value);
  return Object.fromEntries(fields.filter(field => value[field] !== undefined).map(field => [field, value[field]]));
}

export function hermesEndpoint(destination) {
  let url;
  try { url = new URL(destination.webhookUrl); }
  catch (cause) { throw new Error('notifications.destination.webhookUrl must be a complete Hermes webhook URL.', { cause }); }
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error('Hermes webhooks require an HTTP or HTTPS URL.');
  // This identity is retained with originals. Credentials belong in the private environment.
  if (url.username || url.password)
    throw new Error('Keep Hermes credentials in the private environment, referenced by secretEnv. The retained webhookUrl cannot contain credentials.');
  const match = url.pathname.match(/(?:\/p\/([^/]+))?\/webhooks\/([^/]+)$/);
  if (!match) throw new Error('Use the native Hermes /webhooks/<route> URL, including its profile prefix when applicable.');
  const [, profile, route] = match;
  return { url, prefix: url.pathname.slice(0, match.index), route: decodeURIComponent(route),
    ...(profile === undefined ? {} : { profile: decodeURIComponent(profile) }) };
}

export function hermesSecret(destination) {
  const secret = process.env[destination.secretEnv];
  if (typeof secret !== 'string' || !secret.trim())
    throw new Error(`Hermes signing secret is missing. Set ${destination.secretEnv} in the selected Jobber private environment before starting delivery.`);
  return secret;
}
