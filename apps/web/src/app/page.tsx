import Link from 'next/link';

const PLATFORM_CARDS = [
  {
    os: 'Windows 10 / 11',
    capture: 'DXGI Desktop Duplication + WGC Fallback',
    keystore: 'Windows DPAPI / Credential Manager',
    installer: 'NSIS & MSI (x86_64)',
  },
  {
    os: 'macOS 13+',
    capture: 'ScreenCaptureKit + VideoToolbox H.264',
    keystore: 'Apple Keychain (TCC Verified)',
    installer: 'Developer ID Signed DMG',
  },
  {
    os: 'Linux (Wayland & X11)',
    capture: 'XDG Portal + PipeWire / x11rb MIT-SHM',
    keystore: 'Freedesktop Secret Service (oo7)',
    installer: 'DEB, RPM & AppImage',
  },
];

const FAQS = [
  {
    q: 'Does RemoteX route screen video through central servers?',
    a: 'No. Control-plane signaling coordinates session approval and ICE negotiation over TLS/WSS, while media prefers direct peer-to-peer WebRTC (DTLS-SRTP) with optional Coturn relay fallback only when strict NAT blocks P2P.',
  },
  {
    q: 'Can anyone connect just by guessing a 9-digit Device ID?',
    a: 'No. The 9-digit Device ID is strictly a lookup handle. Every session requires explicit host approval, Ed25519 key verification in the OS keystore, and signed SDP DTLS fingerprint attestation.',
  },
  {
    q: 'Can a host revoke control mid-session?',
    a: 'Yes. Hosts have an always-visible active session indicator and an immediate kill-switch that terminates the session and revokes temporary authorization at once.',
  },
];

export default function HomePage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'RemoteX',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Windows 10/11, macOS 13+, Linux (Wayland, X11)',
    description:
      'Independent cross-platform remote desktop and support software built on Rust, Tauri 2, and WebRTC DTLS-SRTP.',
  };

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Hero */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="max-w-3xl">
            <span className="inline-block rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
              Built with Rust, Tauri 2, and WebRTC DTLS-SRTP
            </span>
            <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Fast, permission-first remote desktop built for Windows, macOS, and Linux.
            </h1>
            <p className="mt-5 text-lg text-slate-600">
              RemoteX pairs OS-native hardware capture pipelines with Ed25519 device identity,
              explicit host approval, and P2P-first encrypted WebRTC transport.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                href="/download"
                className="rounded-lg bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Download Desktop Client
              </Link>
              <Link
                href="/security"
                className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Inspect Security Model
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Architecture Showcase */}
      <section className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-bold text-slate-900">Transparent System Architecture</h2>
        <p className="mt-2 max-w-2xl text-slate-600">
          Signaling stays separated from media streams. Private keys stay inside your OS secure
          keystore and are never exported in plaintext.
        </p>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {PLATFORM_CARDS.map((card) => (
            <div key={card.os} className="rounded-xl border border-slate-200 bg-white p-6">
              <h3 className="text-lg font-semibold text-slate-900">{card.os}</h3>
              <dl className="mt-4 space-y-2 text-sm text-slate-600">
                <div>
                  <dt className="font-medium text-slate-800">Capture &amp; Video</dt>
                  <dd>{card.capture}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-800">Identity Keystore</dt>
                  <dd>{card.keystore}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-800">Packaging</dt>
                  <dd>{card.installer}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </section>

      {/* Security Highlights & Use Cases */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Security by Default</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">
              <li>&bull; Ed25519 device proof-of-possession with replay-protected nonces</li>
              <li>&bull; Signed SDP DTLS fingerprint attestation preventing signaling MITM</li>
              <li>&bull; Least-privilege host approval modal (view-only by default)</li>
              <li>&bull; Immediate host kill-switch and instant session revocation</li>
            </ul>
          </div>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              Built for Real Engineering Workflows
            </h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">
              <li>&bull; Live IT support with explicit user-consented permissions</li>
              <li>&bull; Cross-OS engineering collaboration between macOS, Windows, and Linux</li>
              <li>&bull; Metadata-only audit trails with zero keystroke or pixel retention</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Pricing Preview */}
      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Simple Commercial Plans</h2>
            <p className="mt-1 text-slate-600">
              Configurable INR (Razorpay) and USD (Stripe) billing managed server-side.
            </p>
          </div>
          <Link href="/pricing" className="text-sm font-semibold text-slate-900 underline">
            Compare All Plans &rarr;
          </Link>
        </div>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="font-semibold text-slate-900">Starter Free</h3>
            <p className="mt-2 text-sm text-slate-600">Personal support across up to 2 devices.</p>
          </div>
          <div className="rounded-xl border border-slate-900 bg-white p-6">
            <h3 className="font-semibold text-slate-900">Pro Workstation</h3>
            <p className="mt-2 text-sm text-slate-600">
              Multi-monitor switching, encrypted file transfer, and priority TURN relay.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="font-semibold text-slate-900">Business Support</h3>
            <p className="mt-2 text-sm text-slate-600">
              Up to 50 devices, organization member governance, and extended audit retention.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ + CTA */}
      <section className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold text-slate-900">Frequently Asked Questions</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {FAQS.map((item) => (
              <div key={item.q} className="rounded-lg border border-slate-200 bg-slate-50 p-5">
                <h3 className="text-sm font-semibold text-slate-900">{item.q}</h3>
                <p className="mt-2 text-sm text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
