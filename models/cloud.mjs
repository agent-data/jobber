import { createRequire } from 'node:module';
import { privateInput } from './direct-endpoints.mjs';

const require = createRequire(import.meta.url);

// Explicit providers avoid each SDK's automatic chain. Do not give STS
// or SSO the Bedrock region or custom runtime destination. The selected
// profile owns the role and SSO region. See docs/provider-connections.md.
export function profileCredentials() {
  const { fromIni } = require('@aws-sdk/credential-providers');
  return fromIni({
    profile: privateInput('AWS_PROFILE'),
    filepath: privateInput('AWS_SHARED_CREDENTIALS_FILE') || undefined,
    configFilepath: privateInput('AWS_CONFIG_FILE') || undefined,
    clientConfig: { ignoreConfiguredEndpointUrls: true },
    ignoreCache: true,
  });
}

export function azureToken(scope) {
  const { AzureCliCredential, getBearerTokenProvider } = require('@azure/identity');
  const credential = new AzureCliCredential({
    tenantId: privateInput('AZURE_TENANT_ID') || undefined,
    subscription: privateInput('AZURE_SUBSCRIPTION_ID') || undefined,
  });
  return getBearerTokenProvider(credential, scope);
}
