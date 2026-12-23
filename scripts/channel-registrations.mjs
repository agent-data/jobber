// Match the same exact reserved file stems at build time and in the phone instruction.
export function managedPhoneRegistration(name) {
  const match = /^(telegram|linq)-jobber-([a-f0-9]{32})$/.exec(name);
  if (match) return { channel: match[1], registration: match[2] };
}

// Eve keys state and continuations by channel file, not just route path.
// https://eve.dev/docs/channels/custom#file-location-and-identity
export function channelRegistration({ channel, registration }) {
  if (!['linq', 'telegram'].includes(channel) || typeof registration !== 'string' || !/^[a-f0-9]{32}$/.test(registration))
    throw new Error('Check the managed channel registration. Repair this connection before building.');
  return { name: channel + '-jobber-' + registration, route: '/eve/v1/' + channel + '/' + registration };
}
