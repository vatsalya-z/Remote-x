import type { Metadata } from 'next';
import { DownloadPortalClient } from '../../components/DownloadPortalClient';

export const metadata: Metadata = {
  title: 'Download',
  description:
    'Auto-detected RemoteX desktop installers for Windows 10/11, macOS 13+, and Linux (Wayland & X11).',
};

export default function DownloadPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-14">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Download RemoteX</h1>
        <p className="mt-2 text-slate-600">
          Automatic OS detection picks the right native installer for your computer — Windows{' '}
          <code>.exe</code>/<code>.msi</code>, macOS <code>.dmg</code>, or Linux{' '}
          <code>.AppImage</code>/<code>.deb</code>/<code>.rpm</code>.
        </p>
      </div>
      <DownloadPortalClient />
    </div>
  );
}
