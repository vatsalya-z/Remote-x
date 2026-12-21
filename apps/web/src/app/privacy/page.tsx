import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'RemoteX data minimization and zero-screen-retention privacy policy.',
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-16 space-y-4 text-sm text-slate-700">
      <h1 className="text-3xl font-bold text-slate-900">Privacy Policy</h1>
      <p>
        RemoteX processes account credentials via Supabase Auth, device public keys, and
        metadata-only connection logs. Desktop video frames, keystrokes, clipboard text, and file
        transfer bytes are transmitted directly peer-to-peer (or encrypted DTLS-SRTP over TURN) and
        are never inspected or persisted on RemoteX backend servers.
      </p>
    </div>
  );
}
