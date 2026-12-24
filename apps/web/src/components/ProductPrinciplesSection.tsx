import { Reveal3D } from './Reveal3D';
import { Tilt3DCard } from './Tilt3DCard';

const PRINCIPLES = [
  {
    initials: 'ZP',
    title: 'Zero-Storage Media Path',
    role: 'Privacy Architecture',
    quote:
      'Signaling coordinates session setup over TLS/WSS. Screen video prefers direct peer-to-peer DTLS-SRTP and is never stored on RemoteX servers.',
  },
  {
    initials: 'OC',
    title: 'OS-Native User Consent',
    role: 'Permission Model',
    quote:
      'RemoteX honors macOS TCC prompts, Windows UIPI desktop boundaries, and Linux XDG Portals — explicit host approval is required every session.',
  },
  {
    initials: 'VB',
    title: 'Verifiable Releases',
    role: 'v0.1.0 Preview Build',
    quote:
      'Every installer for macOS, Windows, and Linux is published with verifiable SHA-256 checksums directly on GitHub Releases.',
  },
];

export function ProductPrinciplesSection() {
  return (
    <section aria-labelledby="principles-heading" className="bg-white py-12 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
              Built Transparently
            </span>
            <h2
              id="principles-heading"
              className="mt-3 text-[28px] font-bold tracking-tight text-rx-navy sm:text-[32px]"
            >
              Engineering principles behind v0.1.0
            </h2>
            <p className="mt-1.5 text-[13px] text-rx-muted">
              Verified technical commitments today — real customer reviews will be added after live
              production deployments.
            </p>
          </div>
        </Reveal3D>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map((item, idx) => (
            <Reveal3D key={item.title} delayMs={idx * 90} className="h-full">
              <Tilt3DCard
                as="article"
                maxTilt={6}
                className="h-full rounded-xl border border-[#E6ECF5] bg-white p-5 shadow-[0_6px_22px_-12px_rgba(16,24,40,0.1)] hover:border-[#BFDBFE] hover:shadow-[0_18px_36px_-14px_rgba(21,94,239,0.18)]"
              >
                <div className="relative z-10 [transform:translateZ(14px)]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DBEAFE] bg-gradient-to-br from-white to-[#DBEAFE] text-[11px] font-bold text-rx-blue shadow-sm">
                        {item.initials}
                      </span>
                      <div>
                        <h3 className="text-[13.5px] font-bold leading-tight text-rx-navy">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-rx-muted">{item.role}</p>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-rx-success">
                      Verified
                    </span>
                  </div>
                  <p className="mt-3.5 text-[13px] leading-[1.55] text-rx-body">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                </div>
              </Tilt3DCard>
            </Reveal3D>
          ))}
        </div>
      </div>
    </section>
  );
}
