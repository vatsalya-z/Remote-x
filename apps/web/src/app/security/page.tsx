import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Security',
  description:
    'RemoteX cryptographic device identity, WebRTC DTLS-SRTP, and OS privacy compliance.',
};

export default function SecurityPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Security Architecture</h1>
      <p className="mt-3 text-slate-600">
        RemoteX never bypasses OS privacy prompts (macOS TCC, Windows UIPI, or Linux XDG Portals)
        and never stores screen pixels, keystrokes, or clipboard contents on backend servers.
      </p>
      <div className="mt-8 space-y-4">
        {[
          [
            'Ed25519 Device Proof-of-Possession',
            'All registration, signaling WebSocket connections, and key rotations verify Ed25519 signatures against single-use replay nonces.',
          ],
          [
            'End-to-End DTLS Fingerprints',
            'SDP offers and answers include an Ed25519 signature binding the session DTLS certificate fingerprint to the verified peer key.',
          ],
          [
            'Hardened Coturn SSRF Controls',
            'Production TURN relays block loopback, RFC1918 private networks, and cloud metadata IPs (169.254.0.0/16) with 600s HMAC credentials.',
          ],
          [
            'Tenant Isolation & Append-Only Audit Logs',
            'PostgreSQL Row-Level Security isolates user/org records, and immutable triggers prevent modification or deletion of audit_logs.',
          ],
        ].map(([h, p]) => (
          <section key={h} className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">{h}</h2>
            <p className="mt-1 text-sm text-slate-600">{p}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
