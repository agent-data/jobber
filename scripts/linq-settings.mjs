// Escape both separators so labels such as home-2 and home_2 stay distinct.
// https://nodejs.org/api/environment_variables.html#variable-names
export function linqInputs(id = 'linq') {
  const suffix = id === 'linq' ? '' : '_' + id.slice(5).replaceAll('_', '__').replaceAll('-', '_d');
  const api = 'LINQ_API_KEY' + suffix;
  const key = !process.env[api]?.trim() && process.env.LINQ_API_KEY?.trim() ? 'LINQ_API_KEY' : api;
  const secret = 'LINQ_WEBHOOK_SECRET' + suffix;
  const phone = 'JOBBER_LINQ_OWNER_PHONE' + suffix;
  const line = 'JOBBER_LINQ_LINE' + suffix;
  return { key, api, secret, phone, line };
}

export const linqCredential = name => /^(?:LINQ_(?:API_KEY|WEBHOOK_SECRET)|JOBBER_LINQ_(?:OWNER_PHONE|LINE))(?:_[a-z0-9][a-z0-9_]*)?$/.test(name);

export const e164 = value => typeof value === 'string' && /^\+[1-9][0-9]{1,14}$/.test(value);

export function validateLinqConnection(entry, selected, legacy) {
  const { linq, registration, id } = entry;
  const { line, numberId, keyHash, phoneHash, manual, ownerId, chatId, pendingId, selectedAt } = linq;
  const nonempty = value => typeof value === 'string' && value.trim();
  const hex = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
  const allowed = ['line', 'numberId', 'keyHash', 'phoneHash', 'manual', 'ownerId', 'chatId', 'pendingId', 'selectedAt'];
  if (!e164(line) || !nonempty(numberId) || typeof manual !== 'boolean' ||
      ![keyHash, phoneHash].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) ||
      !Number.isFinite(Date.parse(selectedAt)) || Object.keys(linq).some(key => !allowed.includes(key)) ||
      (pendingId !== undefined ? !hex(pendingId) || ownerId !== undefined || chatId !== undefined
        : !nonempty(ownerId) || ownerId === 'unknown' || !nonempty(chatId)) ||
      (id === 'linq' ? registration !== undefined : !hex(registration)))
    throw new Error('Check the saved Linq line and direct chat. Repair this connection before building.');
  if (id !== 'linq' && line === legacy?.line || selected.some(item => item.linq &&
      (item.linq.line === line || item.linq.numberId === numberId || registration && registration === item.registration)))
    throw new Error('A Linq line is already selected. Repair or remove that connection first.');
}
