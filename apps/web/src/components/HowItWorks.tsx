import { DownloadIcon } from './BrandMark';
import { Reveal3D } from './Reveal3D';

const STEPS = [
  {
    number: '1',
    title: 'Download & Install',
    description: 'Install RemoteX on the device you want to access and the device you want to use.',
    icon: <DownloadIcon className="h-5 w-5" />,
  },
  {
    number: '2',
    title: 'Share or Enter Device ID',
    description: "Use the device's unique ID to initiate a connection request.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-5 w-5"
        aria-hidden="true"
      >
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M8 19.5h8M12 16.5v3M8 10.5h8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    number: '3',
    title: 'Approve & Connect',
    description:
      'The host reviews the request, grants the required permissions, and establishes a secure connection.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        className="h-5 w-5"
        aria-hidden="true"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="bg-white py-14 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
              How It Works
            </span>
            <h2
              id="how-it-works-heading"
              className="mt-3 text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              Get connected in three simple steps.
            </h2>
            <p className="mt-1.5 text-[13.5px] text-rx-body">
              Secure remote access without complicated setup.
            </p>
          </div>
        </Reveal3D>

        <ol className="mx-auto mt-10 grid max-w-4xl gap-8 md:grid-cols-3 md:gap-6">
          {STEPS.map((step, index) => (
            <li key={step.number} className="relative">
              {/* Animated 3D energy beam connector */}
              {index < STEPS.length - 1 ? (
                <div
                  className="pointer-events-none absolute -right-12 top-6 hidden w-20 md:block"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 80 16" fill="none" className="h-4 w-full">
                    <path d="M2 8h70" stroke="#BFDBFE" strokeWidth="2" strokeLinecap="round" />
                    <path
                      d="M2 8h70"
                      stroke="#155EEF"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray="6 10"
                      className="rx-beam-flow"
                    />
                    <path
                      d="M68 4l5 4-5 4"
                      stroke="#155EEF"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              ) : null}

              <Reveal3D
                delayMs={index * 110}
                className="group flex flex-col items-center text-center"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#DBEAFE] bg-gradient-to-b from-white via-[#F0F7FF] to-[#DBEAFE] text-rx-blue shadow-[0_12px_26px_-8px_rgba(21,94,239,0.34),inset_0_2px_4px_rgba(255,255,255,0.95)] transition duration-200 group-hover:-translate-y-1 group-hover:scale-105 group-hover:shadow-[0_16px_32px_-8px_rgba(21,94,239,0.45)]">
                  {step.icon}
                </div>
                <h3 className="mt-4 text-[14.5px] font-bold text-rx-navy">
                  {step.number}. {step.title}
                </h3>
                <p className="mt-1 max-w-[230px] text-[12.5px] leading-relaxed text-rx-body">
                  {step.description}
                </p>
              </Reveal3D>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
