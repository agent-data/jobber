export function managedPhoneRegistration(name: string): {channel: 'linq' | 'telegram'; registration: string} | undefined;
export function channelRegistration(entry: {channel: 'linq' | 'telegram'; registration: string}): {name: string; route: string};
