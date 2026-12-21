# RemoteX — Phase 7 SDK Documentation (`PHASE_7_SDK_DOCUMENTATION.md`)

Package: `@remotex/sdk` (`packages/sdk`).

```ts
import { RemoteXClient, createPkcePair, verifyWebhookSignature } from '@remotex/sdk';

// 1. Server-to-server Client Credentials
const client = new RemoteXClient({
  baseUrl: 'https://api.remotex.io/api/v1', // or local NestJS baseUrl
  clientCredentials: {
    clientId: process.env.REMOTEX_CLIENT_ID!,
    clientSecret: process.env.REMOTEX_CLIENT_SECRET!,
    scopes: ['devices:read', 'webhooks:manage'],
  },
  timeoutMs: 8000,
  maxRetries: 1,
});

const devices = await client.listDevices({ limit: 25, offset: 0 });

// 2. PKCE Pair for User OAuth Authorization Code Flow
const pkce = createPkcePair(); // { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' }

// 3. Verify Signed Webhook Payload
const check = verifyWebhookSignature({
  payload: rawRequestBody,
  signatureHeader: req.headers['x-remotex-signature'] as string,
  deliveryId: req.headers['x-remotex-delivery-id'] as string,
  secret: process.env.REMOTEX_WEBHOOK_SECRET!,
  toleranceSeconds: 300,
});
```
