import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'How It Works',
  description: 'How RemoteX separates signaling, device authentication, and P2P WebRTC media.',
};

export default function HowItWorksPage() {
  const steps = [
    [
      '1. Hardware-Backed Device Identity',
      'Each client generates an Ed25519 keypair stored in Apple Keychain, Windows DPAPI, or Linux Secret Service.',
    ],
    [
      '2. Explicit Connection Request',
      'The viewer submits a 9-digit Device ID; the control plane confirms online presence via Redis without exposing PII.',
    ],
    [
      '3. Host Approval & Least Privilege',
      'The host sees an approval dialog and toggles view, input control, clipboard, or file transfer permissions explicitly.',
    ],
    [
      '4. Signed SDP & Encrypted P2P Media',
      'SDP offers carry Ed25519 signatures over DTLS fingerprints so signaling proxies cannot MITM active media.',
    ],
  ];

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">How RemoteX Works</h1>
      <div className="mt-8 space-y-4">
        {steps.map(([title, desc]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-600">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
