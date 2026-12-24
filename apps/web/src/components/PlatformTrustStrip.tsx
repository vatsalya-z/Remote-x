import { AppleIcon, LinuxIcon } from './BrandMark';
import { Reveal3D } from './Reveal3D';

function WindowsColorIcon({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
      <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
      <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
      <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
    </svg>
  );
}

function RustGearIcon({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
      <path
        d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function WebRtcNodesIcon({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="3.4" fill="#34A853" />
      <circle cx="6.2" cy="7.5" r="2.6" fill="#4285F4" />
      <circle cx="17.8" cy="7.5" r="2.6" fill="#FBBC05" />
      <circle cx="7" cy="17" r="2.4" fill="#EA4335" />
      <circle cx="17" cy="17" r="2.4" fill="#155EEF" />
    </svg>
  );
}

function TauriIcon({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      className={className}
      aria-hidden="true"
    >
      <path d="M7.5 8.5A5.5 5.5 0 0117 6.5" stroke="#0EA5E9" strokeLinecap="round" />
      <path d="M16.5 15.5A5.5 5.5 0 017 17.5" stroke="#F59E0B" strokeLinecap="round" />
      <circle cx="10.2" cy="10.2" r="1.8" fill="#0EA5E9" stroke="none" />
      <circle cx="13.8" cy="13.8" r="1.8" fill="#F59E0B" stroke="none" />
    </svg>
  );
}

const PLATFORM_ITEMS = [
  { label: 'Windows', icon: <WindowsColorIcon /> },
  { label: 'macOS', icon: <AppleIcon className="h-[19px] w-[19px] text-rx-navy" /> },
  { label: 'Linux', icon: <LinuxIcon className="h-[19px] w-[19px] text-amber-500" /> },
];

const TECH_ITEMS = [
  {
    label: 'Rust Native Engine',
    icon: <RustGearIcon className="h-[16px] w-[16px] text-[#101828]" />,
  },
  { label: 'Tauri 2', icon: <TauriIcon className="h-[16px] w-[16px]" /> },
  { label: 'WebRTC DTLS-SRTP', icon: <WebRtcNodesIcon className="h-[16px] w-[16px]" /> },
  {
    label: 'Ed25519 Identity',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.9}
        className="h-[16px] w-[16px] text-rx-blue"
        aria-hidden="true"
      >
        <path
          d="M12 3l7 2.8v5.2c0 4.3-2.9 7.9-7 9.4-4.1-1.5-7-5.1-7-9.4V5.8L12 3z"
          strokeLinejoin="round"
        />
        <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

export function PlatformTrustStrip() {
  return (
    <section id="platforms" aria-labelledby="platforms-heading" className="bg-white py-7">
      <Reveal3D>
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2
            id="platforms-heading"
            className="text-center text-[13.5px] font-semibold tracking-tight text-rx-body"
          >
            Built for the platforms you use every day.
          </h2>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-9 gap-y-4 sm:gap-x-14">
            {PLATFORM_ITEMS.map((item) => (
              <div
                key={item.label}
                className="inline-flex cursor-default items-center gap-2.5 rounded-lg px-2.5 py-1 text-[16px] font-semibold text-rx-navy transition duration-200 hover:-translate-y-0.5 hover:bg-rx-blue-light/60"
              >
                {item.icon}
                <span>{item.label}</span>
              </div>
            ))}
          </div>

          <div className="mx-auto mt-5 flex max-w-4xl flex-wrap items-center justify-center gap-x-6 gap-y-2.5 border-t border-[#F1F5F9] pt-4 text-[12px] text-rx-muted">
            <span className="font-semibold uppercase tracking-[0.06em] text-rx-navy/70">
              Core Architecture:
            </span>
            {TECH_ITEMS.map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 font-medium text-rx-body"
              >
                {item.icon}
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        </div>
      </Reveal3D>
    </section>
  );
}
