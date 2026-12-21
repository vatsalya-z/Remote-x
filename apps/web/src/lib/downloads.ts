export type ClientOs = 'windows' | 'macos' | 'linux' | 'unknown';

export interface DownloadOption {
  id: string;
  label: string;
  format: string;
  url: string | null;
  fileName: string;
}

export interface PlatformDownload {
  os: Exclude<ClientOs, 'unknown'>;
  name: string;
  subtitle: string;
  badge: string;
  badgeTone: 'ok' | 'warn' | 'info';
  primaryOption: DownloadOption;
  secondaryOptions: DownloadOption[];
  notes: string;
}

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION?.trim() || '0.1.0';

function normalizeBase(raw: string | undefined): string | null {
  const cleaned = raw?.trim().replace(/\/+$/, '');
  return cleaned && /^https?:\/\//i.test(cleaned) ? cleaned : null;
}

function resolveUrl(
  explicit: string | undefined,
  base: string | null,
  fileName: string,
): string | null {
  const direct = explicit?.trim();
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  if (base) return `${base}/${encodeURIComponent(fileName)}`;
  return null;
}

export function getReleasesPageUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_RELEASES_PAGE_URL?.trim();
  return raw && /^https?:\/\//i.test(raw) ? raw : null;
}

export function getDownloadCatalog(): PlatformDownload[] {
  const base = normalizeBase(process.env.NEXT_PUBLIC_RELEASE_BASE_URL);
  const v = APP_VERSION;

  const winExeName = `RemoteX_${v}_x64-setup.exe`;
  const winMsiName = `RemoteX_${v}_x64_en-US.msi`;
  const macDmgName = `RemoteX_${v}_aarch64.dmg`;
  const macZipName = 'RemoteX-macOS-arm64.zip';
  const linuxAppImageName = `RemoteX_${v}_amd64.AppImage`;
  const linuxDebName = `RemoteX_${v}_amd64.deb`;
  const linuxRpmName = `RemoteX-${v}-1.x86_64.rpm`;

  return [
    {
      os: 'windows',
      name: 'Windows 10 / 11',
      subtitle: '64-bit Intel & AMD (x86_64)',
      badge: 'Awaiting Windows HIL',
      badgeTone: 'warn',
      primaryOption: {
        id: 'windows-nsis',
        label: 'Download for Windows (.exe)',
        format: 'NSIS Installer (.exe)',
        fileName: winExeName,
        url: resolveUrl(process.env.NEXT_PUBLIC_WINDOWS_DOWNLOAD_URL, base, winExeName),
      },
      secondaryOptions: [
        {
          id: 'windows-msi',
          label: 'Enterprise MSI Package',
          format: 'MSI (.msi)',
          fileName: winMsiName,
          url: resolveUrl(process.env.NEXT_PUBLIC_WINDOWS_MSI_URL, base, winMsiName),
        },
      ],
      notes:
        'Includes WebView2 bootstrapper, DXGI capture, Media Foundation H.264 encoder, and host session wiring. Built natively on Windows via GitHub Actions; physical Windows 10/11 GPU HIL validation pending.',
    },
    {
      os: 'macos',
      name: 'macOS 13+',
      subtitle: 'Apple Silicon (M1 / M2 / M3 / M4 / A18)',
      badge: 'Mac-to-Mac Ready',
      badgeTone: 'ok',
      primaryOption: {
        id: 'macos-dmg',
        label: 'Download for macOS (.dmg)',
        format: 'DMG Disk Image (.dmg)',
        fileName: macDmgName,
        url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_DOWNLOAD_URL, base, macDmgName),
      },
      secondaryOptions: [
        {
          id: 'macos-zip',
          label: 'Portable App Archive (.zip)',
          format: 'ZIP (.app bundle)',
          fileName: macZipName,
          url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_ZIP_URL, base, macZipName),
        },
      ],
      notes:
        'Uses native ScreenCaptureKit, VideoToolbox HW H.264, CGEventPost input, and Apple Keychain. Move RemoteX.app to /Applications and allow Screen Recording + Accessibility in System Settings.',
    },
    {
      os: 'linux',
      name: 'Linux',
      subtitle: 'Ubuntu 22.04/24.04 • Debian 12 • Fedora 40/41',
      badge: 'Awaiting Linux HIL',
      badgeTone: 'info',
      primaryOption: {
        id: 'linux-appimage',
        label: 'Download AppImage',
        format: 'AppImage (x86_64)',
        fileName: linuxAppImageName,
        url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_APPIMAGE_URL, base, linuxAppImageName),
      },
      secondaryOptions: [
        {
          id: 'linux-deb',
          label: 'Ubuntu / Debian (.deb)',
          format: 'DEB (.deb)',
          fileName: linuxDebName,
          url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_DEB_URL, base, linuxDebName),
        },
        {
          id: 'linux-rpm',
          label: 'Fedora (.rpm)',
          format: 'RPM (.rpm)',
          fileName: linuxRpmName,
          url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_RPM_URL, base, linuxRpmName),
        },
      ],
      notes:
        'Targets WebKitGTK 4.1, PipeWire + XDG Desktop Portal (Wayland), and x11rb (X11). VA-API/NVENC encoding requires physical Linux GPU validation.',
    },
  ];
}

export function detectClientOs(): ClientOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  const platform = (uaData?.platform || navigator.platform || '').toLowerCase();
  const ua = (navigator.userAgent || '').toLowerCase();

  if (platform.includes('win') || ua.includes('windows')) return 'windows';
  if (platform.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) return 'macos';
  if (platform.includes('linux') || ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'unknown';
}
