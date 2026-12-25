// https://docs.npmjs.com/cli/v11/commands/npm-run/#description
export const reviewCommand = 'npm run --silent setup -- --json';

export function featureFlags(features) {
  return [...new Set(features)].map(id => ' --feature ' + id).join('');
}

export function softwareCommand(features) {
  return reviewCommand + ' --software-only' + featureFlags(features);
}
