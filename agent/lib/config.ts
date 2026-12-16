import config from '../../.jobber-build/config.json' with { type: 'json' };

export { config };

export function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Set ${name} in the process environment or your Jobber .env (normally ~/.jobber/.env). Run npm run config for credential status. See README.md.`);
  }
  return value;
}
