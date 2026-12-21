import { createClient } from '@supabase/supabase-js';

function requireVar(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing env var ${name}. Run with --env-file=.env`);
  }
  return val;
}

async function main(): Promise<void> {
  const supabaseUrl = requireVar('SUPABASE_URL');
  const publishableKey = requireVar('SUPABASE_PUBLISHABLE_KEY');
  const secretKey = requireVar('SUPABASE_SECRET_KEY');

  // 1. Verify Auth settings with publishable key (tests publishable key validity at Supabase gateway)
  const authSettingsRes = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: publishableKey },
  });
  console.log(
    `[auth/v1/settings publishable] HTTP ${authSettingsRes.status} (${authSettingsRes.ok ? 'OK' : 'FAIL'})`,
  );

  // 2. Verify publishable client query (respects RLS; expects 0 rows or 42P01/PGRST205 if schema unapplied)
  const publicClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const pubProbe = await publicClient.from('devices').select('id').limit(1);
  console.log(
    `[public devices probe] status=${pubProbe.status} rows=${pubProbe.data?.length ?? 0} error=${pubProbe.error ? `${pubProbe.error.code ?? 'none'}:${pubProbe.error.message}` : 'none'}`,
  );

  // 3. Verify admin/secret client against RemoteX devices table
  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const adminProbe = await admin.from('devices').select('id').limit(1);
  const auditProbe = await admin.from('audit_logs').select('id').limit(1);

  console.log(
    `[admin devices probe] status=${adminProbe.status} rows=${adminProbe.data?.length ?? 0} error=${adminProbe.error ? `${adminProbe.error.code ?? 'none'}:${adminProbe.error.message}` : 'none'}`,
  );
  console.log(
    `[admin audit_logs probe] status=${auditProbe.status} rows=${auditProbe.data?.length ?? 0} error=${auditProbe.error ? `${auditProbe.error.code ?? 'none'}:${auditProbe.error.message}` : 'none'}`,
  );

  if (!authSettingsRes.ok || adminProbe.status === 401 || adminProbe.status === 403) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Supabase verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
