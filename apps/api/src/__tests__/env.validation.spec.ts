import { describe, expect, it } from 'vitest';
import { validateEnv } from '../config/env.validation';

const VALID_TEST_ENV = {
  NODE_ENV: 'test',
  APP_VERSION: '0.1.0',
  PORT: '4000',
  SUPABASE_URL: 'https://example-project.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock_key',
  SUPABASE_SECRET_KEY: 'sb_secret_mock_key',
};

describe('validateEnv', () => {
  it('accepts valid environment configuration', () => {
    const parsed = validateEnv(VALID_TEST_ENV);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.SUPABASE_URL).toBe('https://example-project.supabase.co');
  });

  it('rejects missing SUPABASE_SECRET_KEY', () => {
    expect(() => validateEnv({ ...VALID_TEST_ENV, SUPABASE_SECRET_KEY: '' })).toThrow(
      /SUPABASE_SECRET_KEY/,
    );
  });

  it('rejects non-https SUPABASE_URL', () => {
    expect(() =>
      validateEnv({ ...VALID_TEST_ENV, SUPABASE_URL: 'http://localhost:54321' }),
    ).toThrow(/https/);
  });

  it('rejects secret key accidentally placed in SUPABASE_PUBLISHABLE_KEY', () => {
    expect(() =>
      validateEnv({ ...VALID_TEST_ENV, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_wrong_slot' }),
    ).toThrow(/secret key/i);
  });
});
