import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../common/logging/redacted-logger';
import { validateEnv } from '../config/env.validation';
import { RelayService } from '../modules/relay/relay.service';

const BASE_ENV = {
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
  SUPABASE_SECRET_KEY: 'sb_secret_test_key',
};

describe('RelayService optional external static TURN (Metered.ca / Xirsys)', () => {
  it('validates paired TURN_STATIC_USERNAME / TURN_STATIC_CREDENTIAL with TURN_URLS', () => {
    expect(() =>
      validateEnv({
        ...BASE_ENV,
        TURN_STATIC_USERNAME: 'metered-user',
      }),
    ).toThrow(/TURN_STATIC_USERNAME and TURN_STATIC_CREDENTIAL/);

    expect(() =>
      validateEnv({
        ...BASE_ENV,
        TURN_STATIC_USERNAME: 'metered-user',
        TURN_STATIC_CREDENTIAL: 'metered-pass',
      }),
    ).toThrow(/TURN_URLS must be set/);

    const valid = validateEnv({
      ...BASE_ENV,
      TURN_URLS:
        'turn:standard.relay.metered.ca:80,turns:standard.relay.metered.ca:443?transport=tcp',
      TURN_STATIC_USERNAME: 'metered-user',
      TURN_STATIC_CREDENTIAL: 'metered-pass',
    });
    expect(valid.TURN_STATIC_USERNAME).toBe('metered-user');
    expect(valid.TURN_STATIC_CREDENTIAL).toBe('metered-pass');
    expect(valid.TURN_URLS).toHaveLength(2);
  });

  it('issues external static TURN credentials when configured (session & regional)', () => {
    const config = new ConfigService({
      STUN_URLS: ['stun:stun.relay.metered.ca:80'],
      TURN_URLS: [
        'turn:standard.relay.metered.ca:80',
        'turns:standard.relay.metered.ca:443?transport=tcp',
      ],
      TURN_STATIC_USERNAME: 'metered-user',
      TURN_STATIC_CREDENTIAL: 'metered-pass',
      TURN_CREDENTIAL_TTL_SECONDS: 600,
    });
    const relay = new RelayService(config);

    const sessionBundle = relay.issueSessionTurnCredentials('sess-1', 600, 1_700_000_000);
    expect(sessionBundle.iceServers[1]).toEqual({
      urls: [
        'turn:standard.relay.metered.ca:80',
        'turns:standard.relay.metered.ca:443?transport=tcp',
      ],
      username: 'metered-user',
      credential: 'metered-pass',
    });

    const regionalBundle = relay.issueRegionalTurnCredentials({
      sessionId: 'sess-2',
      nowUnixSeconds: 1_700_000_000,
    });
    expect(regionalBundle.iceServers[1]?.username).toBe('metered-user');
    expect(regionalBundle.iceServers[1]?.credential).toBe('metered-pass');
  });

  it('preserves default Coturn HMAC-SHA1 mode when static credentials are unset', () => {
    const config = new ConfigService({
      STUN_URLS: ['stun:stun.l.google.com:19302'],
      TURN_URLS: ['turn:127.0.0.1:3478?transport=udp'],
      TURN_SHARED_SECRET: 'test-coturn-hmac-secret',
      TURN_CREDENTIAL_TTL_SECONDS: 600,
    });
    const relay = new RelayService(config);

    const bundle = relay.issueSessionTurnCredentials('sess-hmac', 600, 1_700_000_000);
    const turn = bundle.iceServers[1];
    expect(turn?.username).toBe('1700000600:sess-hmac');
    expect(relay.verifyTurnCredential(turn!.username!, turn!.credential!, 1_700_000_010)).toBe(
      true,
    );
  });

  it('redacts TURN_STATIC_CREDENTIAL in structured logs', () => {
    expect(redactSecrets('env TURN_STATIC_CREDENTIAL=super-secret-value ok')).toBe(
      'env TURN_STATIC_CREDENTIAL=[REDACTED] ok',
    );
  });
});
