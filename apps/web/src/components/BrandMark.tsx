import Link from 'next/link';

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const iconClass =
    size === 'sm' ? 'h-8 w-8 rounded-lg text-[11px]' : 'h-9 w-9 rounded-[10px] text-xs';
  const textClass = size === 'sm' ? 'text-[17px]' : 'text-[19px]';

  return (
    <Link
      href="/"
      className="inline-flex shrink-0 items-center gap-2.5 font-bold tracking-tight text-rx-navy"
      aria-label="RemoteX home"
    >
      <span
        className={`inline-flex items-center justify-center bg-gradient-to-br from-rx-navy to-rx-blue font-extrabold text-white shadow-sm ${iconClass}`}
      >
        RX
      </span>
      <span className={`${textClass} font-bold tracking-tight`}>RemoteX</span>
    </Link>
  );
}

export function AppleIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.36 12.64c-.02-2.16 1.76-3.2 1.84-3.25-1-1.46-2.56-1.66-3.12-1.68-1.33-.13-2.59.78-3.26.78-.67 0-1.71-.76-2.81-.74-1.45.02-2.78.84-3.52 2.13-1.5 2.6-.38 6.46 1.08 8.57.71 1.03 1.56 2.19 2.68 2.15 1.08-.04 1.48-.69 2.78-.69 1.3 0 1.66.69 2.8.67 1.16-.02 1.89-1.05 2.6-2.08.82-1.2 1.16-2.36 1.18-2.42-.03-.01-2.23-.86-2.25-3.44zM14.2 6.32c.59-.72.99-1.72.88-2.72-.85.03-1.88.57-2.49 1.28-.55.63-1.03 1.65-.9 2.62.95.07 1.92-.48 2.51-1.18z" />
    </svg>
  );
}

export function WindowsIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3 5.5L10.4 4.5v7.1H3V5.5zm8.4-1.1L21 3v8.6h-9.6V4.4zM3 12.6h7.4v7.1L3 18.7v-6.1zm8.4 0H21V21l-9.6-1.4v-7z" />
    </svg>
  );
}

export function LinuxIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2.2c-2.2 0-3.4 1.8-3.4 4.1 0 1.1.2 2.1-.1 2.9-.5 1.3-1.7 2.8-2.2 4.6-.4 1.4-.2 2.8.5 3.8-.5.3-1.1.6-1.3 1.2-.3.8.3 1.4 1.3 1.6 1 .2 2.2.5 3 .9.5.3 1 .5 1.6.5h1.2c.6 0 1.1-.2 1.6-.5.8-.4 2-.7 3-.9 1-.2 1.6-.8 1.3-1.6-.2-.6-.8-.9-1.3-1.2.7-1 .9-2.4.5-3.8-.5-1.8-1.7-3.3-2.2-4.6-.3-.8-.1-1.8-.1-2.9 0-2.3-1.2-4.1-3.4-4.1zm-1.1 3.7c.4 0 .7.4.7.9s-.3.9-.7.9-.7-.4-.7-.9.3-.9.7-.9zm2.2 0c.4 0 .7.4.7.9s-.3.9-.7.9-.7-.4-.7-.9.3-.9.7-.9zM12 8.2c.8 0 1.6.4 1.6.8 0 .5-.7 1-1.6 1s-1.6-.5-1.6-1c0-.4.8-.8 1.6-.8zm0 2.6c1.4 0 2.8 1.4 3.2 3.3.3 1.4.2 3.2-.8 4.1-.6.6-1.5.9-2.4.9s-1.8-.3-2.4-.9c-1-.9-1.1-2.7-.8-4.1.4-1.9 1.8-3.3 3.2-3.3z" />
    </svg>
  );
}

export function ChevronDownIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      className={className}
      aria-hidden="true"
    >
      <path d="M5 7.5l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DownloadIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      className={className}
      aria-hidden="true"
    >
      <path
        d="M10 3v9.5m0 0l-3.5-3.5M10 12.5l3.5-3.5M4 15.5h12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckCircleIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.7-9.7a.75.75 0 00-1.06-1.06L9 10.88 7.36 9.24a.75.75 0 10-1.06 1.06l2.17 2.17a.75.75 0 001.06 0l4.17-4.17z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export function GlobeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      className={className}
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7.25" />
      <path d="M2.75 10h14.5M10 2.75c2 2.2 3 4.6 3 7.25s-1 5.05-3 7.25c-2-2.2-3-4.6-3-7.25s1-5.05 3-7.25z" />
    </svg>
  );
}
