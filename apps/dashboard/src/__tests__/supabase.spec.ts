import { afterEach, describe, expect, it, vi } from 'vitest';

describe('createSupabaseBrowserClient', () => {
  afterEach(() => {
    vi.resetModules();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  it('rejects server secret key passed into public browser env', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_secret_forbidden_in_browser';

    const { createSupabaseBrowserClient } = await import('../lib/supabase');
    expect(() => createSupabaseBrowserClient()).toThrow(/secret key/i);
  });

  it('initializes browser client with publishable key', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_safe_mock';

    const { createSupabaseBrowserClient } = await import('../lib/supabase');
    expect(createSupabaseBrowserClient()).toBeDefined();
  });
});
