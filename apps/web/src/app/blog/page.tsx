import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Blog & Engineering Updates',
  description: 'Architecture notes and verification milestones from the RemoteX team.',
};

export default function BlogPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Engineering Notes</h1>
      <article className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
        <p className="text-xs font-medium text-slate-500">December 2026 &bull; Architecture</p>
        <h2 className="mt-1 text-lg font-semibold text-slate-900">
          Validating VideoToolbox H.264 &amp; Ed25519 SDP Binding Before Feature Freeze
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          How empirical Phase 1 benchmarks across Apple M1 VideoToolbox, WKWebView WebGL2 shaders,
          and Rust WebRTC stacks shaped our production transport and security choices.
        </p>
      </article>
    </div>
  );
}
