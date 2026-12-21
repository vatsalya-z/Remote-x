import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { RedactedLogger, redactSecrets } from '../common/logging/redacted-logger';
import { SupabaseService } from '../modules/supabase/supabase.service';

describe('SupabaseService (mocked unit tests)', () => {
  it('initializes admin, public, and user-scoped clients with safe mock keys', () => {
    const mockConfig = new ConfigService({
      SUPABASE_URL: 'https://example-project.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
      SUPABASE_SECRET_KEY: 'sb_secret_test_only',
    });

    const service = new SupabaseService(mockConfig);
    service.onModuleInit();

    expect(service.getAdminClient()).toBeDefined();
    expect(service.getPublicClient()).toBeDefined();
    expect(service.createUserScopedClient('mock.jwt.token')).toBeDefined();
  });

  it('throws clear error when required Supabase env vars are missing', () => {
    const mockConfig = new ConfigService({});
    expect(() => new SupabaseService(mockConfig)).toThrow(/SUPABASE_URL/);
  });

  it('reports unreachable honestly when fetch fails', async () => {
    const mockConfig = new ConfigService({
      SUPABASE_URL: 'https://example-project.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
      SUPABASE_SECRET_KEY: 'sb_secret_test_only',
    });
    const service = new SupabaseService(mockConfig);
    service.onModuleInit();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    const status = await service.checkHealth();
    expect(status.reachable).toBe(false);
    expect(status.schemaApplied).toBe(false);
    fetchSpy.mockRestore();
  });

  it('redacts secret key patterns in logs', () => {
    const clean = redactSecrets('Failed with key sb_secret_abc123XYZ and Bearer tok_999');
    expect(clean).not.toContain('abc123XYZ');
    expect(clean).not.toContain('tok_999');
    expect(clean).toContain('[REDACTED]');
  });

  it('preserves Error name and message while redacting secrets', () => {
    const clean = redactSecrets(new Error('Startup failed with sb_secret_abc123XYZ'));
    expect(clean).toBe('Error: Startup failed with sb_secret_[REDACTED]');
    expect(clean).not.toBe('{}');
    expect(clean).not.toContain('abc123XYZ');
  });

  it('emits sanitized Error name, message, and stack via RedactedLogger.error', () => {
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const logger = new RedactedLogger('TestContext');
    const err = new Error('Missing SUPABASE_URL with --static-auth-secret=supersecretvalue');
    logger.error(err);
    const output = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
    stderrSpy.mockRestore();

    expect(output).toContain('Error: Missing SUPABASE_URL');
    expect(output).toContain('--static-auth-secret=[REDACTED]');
    expect(output).not.toContain('supersecretvalue');
    expect(output).not.toContain('{}');
  });
});
