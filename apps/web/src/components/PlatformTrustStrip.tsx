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

const PLATFORM_ITEMS = [
  { label: 'Windows', icon: <WindowsColorIcon /> },
  { label: 'macOS', icon: <AppleIcon className="h-[19px] w-[19px] text-rx-navy" /> },
  { label: 'Linux', icon: <LinuxIcon className="h-[19px] w-[19px] text-amber-500" /> },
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
        </div>
      </Reveal3D>
    </section>
  );
}
