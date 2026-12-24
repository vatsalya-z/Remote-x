import Image from 'next/image';
import Link from 'next/link';
import { CheckCircleIcon } from './BrandMark';
import { Reveal3D } from './Reveal3D';
import { Tilt3DCard } from './Tilt3DCard';

const SECURITY_PRINCIPLES = [
  'Ed25519 Device Identity',
  'End-to-End DTLS Encrypted Media',
  'Explicit Host Approval',
  'Least-Privilege Permissions',
  'Immediate Session Revocation',
];

export function SecurityPanel() {
  return (
    <section id="security" aria-labelledby="security-heading" className="bg-white py-6">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="relative overflow-hidden rounded-2xl border border-[#DCEAFE] bg-gradient-to-r from-[#EEF5FF] via-[#E9F2FF] to-[#EEF5FF] px-6 py-8 shadow-[0_14px_40px_-24px_rgba(21,94,239,0.28)] sm:px-9 sm:py-9 lg:px-11 lg:py-10">
            <div
              className="rx-3d-grid-bg pointer-events-none absolute inset-0 opacity-40"
              style={{
                maskImage:
                  'radial-gradient(ellipse 65% 80% at 50% 50%, black 15%, transparent 82%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 65% 80% at 50% 50%, black 15%, transparent 82%)',
              }}
              aria-hidden="true"
            />

            <div className="relative grid items-center gap-8 lg:grid-cols-12">
              {/* Left Copy */}
              <div className="lg:col-span-4">
                <span className="inline-flex rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
                  Security First
                </span>
                <h2
                  id="security-heading"
                  className="mt-3.5 text-[26px] font-bold leading-[1.18] tracking-tight text-rx-navy sm:text-[32px]"
                >
                  Built on a privacy-first security architecture.
                </h2>
                <p className="mt-3 text-[13.5px] leading-relaxed text-rx-body">
                  Your devices. Your permissions. Your control. RemoteX is designed around verified
                  device identity, encrypted connections, and explicit session approval.
                </p>
                <Link
                  href="/security"
                  className="mt-5 inline-flex items-center gap-2 rounded-lg border border-rx-border bg-white px-4 py-2 text-[12.5px] font-semibold text-rx-navy shadow-sm transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:text-rx-blue"
                >
                  <span>Explore Security Architecture</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>

              {/* Center Interactive 3D Orbiting Shield */}
              <div className="rx-perspective-stage flex justify-center lg:col-span-4">
                <Tilt3DCard
                  maxTilt={11}
                  glare={false}
                  className="relative flex items-center justify-center"
                >
                  <div className="rx-preserve-3d relative flex h-[240px] w-[240px] items-center justify-center sm:h-[260px] sm:w-[260px]">
                    {/* Ambient radial glow */}
                    <div
                      className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(21,94,239,0.28),rgba(96,165,250,0.08)_50%,transparent_72%)] blur-xl"
                      aria-hidden="true"
                    />

                    {/* Primary 3D tilted orbital ring */}
                    <div
                      className="rx-orbit-ring pointer-events-none absolute h-[230px] w-[230px] rounded-full border-2 border-[#60A5FA]/55 shadow-[0_0_20px_rgba(21,94,239,0.25)]"
                      aria-hidden="true"
                    >
                      <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-rx-blue shadow-[0_0_12px_rgba(21,94,239,0.9)]" />
                    </div>

                    {/* Counter-rotating outer tilted orbital ring */}
                    <div
                      className="rx-orbit-ring-rev pointer-events-none absolute h-[256px] w-[256px] rounded-full border border-dashed border-[#3B82F6]/45"
                      aria-hidden="true"
                    >
                      <span className="absolute -bottom-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.85)]" />
                    </div>

                    {/* Levitating 3D Glass RX Shield */}
                    <div className="rx-shield-levitate relative h-[205px] w-[205px] sm:h-[225px] sm:w-[225px]">
                      <Image
                        src="/images/security-shield.jpg"
                        alt="RemoteX 3D frosted crystal security shield displaying the RX emblem"
                        width={470}
                        height={470}
                        className="h-full w-full select-none object-contain mix-blend-multiply drop-shadow-[0_22px_32px_rgba(21,94,239,0.28)]"
                        style={{
                          maskImage:
                            'radial-gradient(ellipse 68% 72% at 50% 50%, black 46%, transparent 78%)',
                          WebkitMaskImage:
                            'radial-gradient(ellipse 68% 72% at 50% 50%, black 46%, transparent 78%)',
                        }}
                      />
                    </div>
                  </div>
                </Tilt3DCard>
              </div>

              {/* Right Principles */}
              <ul className="space-y-3.5 lg:col-span-4">
                {SECURITY_PRINCIPLES.map((text) => (
                  <li
                    key={text}
                    className="flex items-center gap-2.5 text-[13.5px] font-medium text-rx-navy transition-transform duration-150 hover:translate-x-1"
                  >
                    <CheckCircleIcon className="h-[18px] w-[18px] shrink-0 text-rx-blue" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal3D>
      </div>
    </section>
  );
}
