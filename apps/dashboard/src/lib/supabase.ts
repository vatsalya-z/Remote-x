import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

/**
 * Returns a browser-safe Supabase client initialized strictly with the public
 * project URL and publishable key. Secret keys must never be bundled into frontend code.
 */
export function createSupabaseBrowserClient(): SupabaseClient {
  if (browserClient) {
    return browserClient;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!supabaseUrl || !publishableKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }

  if (publishableKey.startsWith('sb_secret_')) {
    throw new Error('Refusing to initialize browser Supabase client with a secret key.');
  }

  browserClient = createClient(supabaseUrl, publishableKey);
  return browserClient;
}
