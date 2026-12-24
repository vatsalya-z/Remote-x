import Image from 'next/image';
import Link from 'next/link';

interface CtaLink {
  label: string;
  href: string;
  external?: boolean;
}

interface SupportPageHeroProps {
  eyebrow: string;
  titlePrefix: string;
  titleHighlight: string;
  description: string;
  iconSrc: string;
  iconAlt: string;
  metaLine?: string;
  primaryCta?: CtaLink;
  secondaryCta?: CtaLink;
}

export function SupportPageHero({
  eyebrow,
  titlePrefix,
  titleHighlight,
  description,
  iconSrc,
  iconAlt,
  metaLine,
  primaryCta,
  secondaryCta,
}: SupportPageHeroProps) {
  return (
    <section className="relative overflow-x-clip bg-gradient-to-b from-[#EEF5FF] via-[#F6F9FF] to-white pb-12 pt-10 sm:pb-14 sm:pt-12">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_52%_72%_at_76%_46%,rgba(59,130,246,0.16),rgba(191,219,254,0.1)_46%,transparent_72%)]"
        aria-hidden="true"
      />
      <div
        className="rx-3d-grid-bg pointer-events-none absolute inset-x-0 bottom-0 h-44 opacity-50"
        style={{
          transform: 'perspective(750px) rotateX(64deg) scale(1.25)',
          transformOrigin: 'center bottom',
          maskImage: 'radial-gradient(ellipse 68% 85% at 62% 100%, black 15%, transparent 80%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 85% at 62% 100%, black 15%, transparent 80%)',
        }}
        aria-hidden="true"
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
        <div className="lg:col-span-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>{eyebrow}</span>
          </span>

          <h1 className="mt-4 text-balance text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-rx-navy sm:text-[44px] lg:text-[48px]">
            {titlePrefix}&nbsp;<span className="text-rx-blue">{titleHighlight}</span>
          </h1>

          <p className="mt-4 max-w-2xl text-[15.5px] leading-[1.6] text-rx-body">{description}</p>

          {metaLine ? (
            <p className="mt-3 text-[12px] font-semibold text-rx-muted">{metaLine}</p>
          ) : null}

          {primaryCta || secondaryCta ? (
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              {primaryCta ? (
                primaryCta.external ? (
                  <a
                    href={primaryCta.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
                  >
                    <span>{primaryCta.label}</span>
                  </a>
                ) : (
                  <Link
                    href={primaryCta.href}
                    className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
                  >
                    <span>{primaryCta.label}</span>
                  </Link>
                )
              ) : null}

              {secondaryCta ? (
                secondaryCta.external ? (
                  <a
                    href={secondaryCta.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DCE6F8] bg-white/90 px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
                  >
                    <span>{secondaryCta.label}</span>
                  </a>
                ) : (
                  <Link
                    href={secondaryCta.href}
                    className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DCE6F8] bg-white/90 px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
                  >
                    <span>{secondaryCta.label}</span>
                  </Link>
                )
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex justify-center lg:col-span-4 lg:justify-end">
          <div className="relative flex h-44 w-44 items-center justify-center sm:h-52 sm:w-52">
            <div
              className="pointer-events-none absolute inset-3 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.3),rgba(21,94,239,0.1)_55%,transparent_75%)] blur-xl"
              aria-hidden="true"
            />
            <div
              className="rx-orbit-ring pointer-events-none absolute h-44 w-44 rounded-full border border-[#60A5FA]/50 sm:h-52 sm:w-52"
              aria-hidden="true"
            >
              <span className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-rx-blue shadow-[0_0_10px_rgba(21,94,239,0.9)]" />
            </div>
            <Image
              src={iconSrc}
              alt={iconAlt}
              width={180}
              height={180}
              priority
              unoptimized
              className="rx-float-slow relative h-32 w-32 select-none object-contain drop-shadow-[0_22px_34px_rgba(21,94,239,0.28)] sm:h-36 sm:w-36"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
