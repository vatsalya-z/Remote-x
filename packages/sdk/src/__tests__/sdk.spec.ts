import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPkcePair, RemoteXClient, verifyWebhookSignature } from '../index';

describe('@remotex/sdk unit tests', () => {
  it('generates RFC 7636 S256 PKCE verifier/challenge pairs', () => {
    const pkce = createPkcePair();
    expect(pkce.codeChallengeMethod).toBe('S256');
    const expected = createHash('sha256').update(pkce.codeVerifier, 'utf8').digest('base64url');
    expect(pkce.codeChallenge).toBe(expected);
  });

  it('verifies valid webhook HMAC signatures and rejects tampering, wrong secrets, or stale replay timestamps', () => {
    const secret = 'rx_whsec_unit_test_secret_12345';
    const deliveryId = 'deliv-001';
    const payload = JSON.stringify({ id: deliveryId, event: 'device.online' });
    const now = 1_760_000_000;
    const sig = createHmac('sha256', secret)
      .update(`${now}.${deliveryId}.${payload}`, 'utf8')
      .digest('hex');
    const header = `t=${now},v1=${sig}`;

    expect(
      verifyWebhookSignature({ payload, signatureHeader: header, deliveryId, secret, nowUnix: now })
        .valid,
    ).toBe(true);

    expect(
      verifyWebhookSignature({
        payload: `${payload} `,
        signatureHeader: header,
        deliveryId,
        secret,
        nowUnix: now,
      }).valid,
    ).toBe(false);

    expect(
      verifyWebhookSignature({
        payload,
        signatureHeader: header,
        deliveryId: 'deliv-999',
        secret,
        nowUnix: now,
      }).valid,
    ).toBe(false);

    expect(
      verifyWebhookSignature({
        payload,
        signatureHeader: header,
        deliveryId,
        secret: 'wrong_secret',
        nowUnix: now,
      }).valid,
    ).toBe(false);

    expect(
      verifyWebhookSignature({
        payload,
        signatureHeader: header,
        deliveryId,
        secret,
        nowUnix: now + 601,
      }).valid,
    ).toBe(false);
  });

  it('retries 503 responses and throws structured RemoteXApiError on non-2xx', async () => {
    let calls = 0;
    const client = new RemoteXClient({
      baseUrl: 'https://api.example.test/api/v1',
      accessToken: 'rx_at_mock',
      maxRetries: 1,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ code: 'TEMPORARY', message: 'Retry me' }), {
            status: 503,
            headers: { 'x-request-id': 'req_1' },
          });
        }
        return new Response(JSON.stringify({ code: 'INSUFFICIENT_SCOPE', message: 'Denied' }), {
          status: 403,
          headers: { 'x-request-id': 'req_2' },
        });
      },
    });

    await expect(client.listDevices()).rejects.toMatchObject({
      status: 403,
      code: 'INSUFFICIENT_SCOPE',
      requestId: 'req_2',
    });
    expect(calls).toBe(2);
  });
});
