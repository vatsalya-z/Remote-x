import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Features',
  description: 'RemoteX cross-platform remote desktop, permission control, and WebRTC features.',
};

export default function FeaturesPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Platform Features</h1>
      <p className="mt-3 text-slate-600">
        Designed independently around modular Rust native cores and strict OS privacy models.
      </p>
      <div className="mt-10 grid gap-6 md:grid-cols-2">
        {[
          [
            'Real-Time H.264 Pipeline',
            'Hardware acceleration via VideoToolbox, Media Foundation, and VA-API / NVENC with zero-B-frame latency tuning.',
          ],
          [
            'Peer-to-Peer WebRTC',
            'Direct ICE/STUN connectivity with ephemeral HMAC Coturn relay fallback when corporate firewalls block UDP.',
          ],
          [
            'Least-Privilege Host Approval',
            'Screen view, mouse/keyboard control, clipboard, and file transfer are gated independently per session.',
          ],
          [
            'Multi-Monitor & High-DPI',
            'Normalized logical coordinates across Retina macOS, Windows PerMonitorV2 DPI, and Linux fractional scaling.',
          ],
        ].map(([title, body]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
            <p className="mt-2 text-sm text-slate-600">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
