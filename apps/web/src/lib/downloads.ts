export type ClientOs = 'windows' | 'macos' | 'linux' | 'unknown';

export type PlatformAvailability = 'available' | 'preview' | 'pending' | 'coming_soon';

export interface DownloadOption {
  id: string;
  label: string;
  shortLabel: string;
  format: string;
  url: string | null;
  fileName: string;
  sizeLabel: string;
  sha256: string;
}

export interface PlatformDownload {
  os: Exclude<ClientOs, 'unknown'>;
  name: string;
  subtitle: string;
  architecture: string;
  availability: PlatformAvailability;
  badge: string;
  badgeTone: 'ok' | 'warn' | 'info';
  primaryOption: DownloadOption;
  secondaryOptions: DownloadOption[];
  notes: string;
}

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION?.trim() || '0.1.0';

export const DEFAULT_RELEASE_BASE_URL =
  'https://github.com/vatsalya-z/Remote-x/releases/download/v0.1.0';

export const DEFAULT_RELEASES_PAGE_URL =
  'https://github.com/vatsalya-z/Remote-x/releases/tag/v0.1.0';

function normalizeBase(raw: string | undefined): string {
  const cleaned = raw?.trim().replace(/\/+$/, '');
  return cleaned && /^https?:\/\//i.test(cleaned) ? cleaned : DEFAULT_RELEASE_BASE_URL;
}

function resolveUrl(explicit: string | undefined, base: string, fileName: string): string | null {
  const direct = explicit?.trim();
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  return `${base}/${encodeURIComponent(fileName)}`;
}

export function getReleasesPageUrl(): string {
  const raw = process.env.NEXT_PUBLIC_RELEASES_PAGE_URL?.trim();
  return raw && /^https?:\/\//i.test(raw) ? raw : DEFAULT_RELEASES_PAGE_URL;
}

export function getDownloadCatalog(): PlatformDownload[] {
  const base = normalizeBase(process.env.NEXT_PUBLIC_RELEASE_BASE_URL);
  const v = APP_VERSION;

  const winExeName = `RemoteX_${v}_x64-setup.exe`;
  const winMsiName = `RemoteX_${v}_x64_en-US.msi`;
  const macDmgName = `RemoteX_${v}_aarch64.dmg`;
  const macZipName = 'RemoteX-macOS-arm64.zip';
  const linuxDebName = `RemoteX_${v}_amd64.deb`;
  const linuxRpmName = `RemoteX-${v}-1.x86_64.rpm`;
  const linuxAppImageName = `RemoteX_${v}_amd64.AppImage`;

  return [
    {
      os: 'macos',
      name: 'macOS',
      subtitle: 'macOS 13+ (Apple Silicon)',
      architecture: 'arm64',
      availability: 'available',
      badge: 'Available',
      badgeTone: 'ok',
      primaryOption: {
        id: 'macos-dmg',
        label: 'Download for macOS (.dmg)',
        shortLabel: 'Download .dmg',
        format: 'DMG Disk Image (.dmg)',
        fileName: macDmgName,
        sizeLabel: '12.1 MB',
        sha256: '289a9de787b75a387a182ad30c5b597da4dcf8f8816a7ec878b49af48710bd56',
        url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_DOWNLOAD_URL, base, macDmgName),
      },
      secondaryOptions: [
        {
          id: 'macos-zip',
          label: 'Portable App Archive (.zip)',
          shortLabel: 'Portable .zip',
          format: 'ZIP (.app bundle)',
          fileName: macZipName,
          sizeLabel: '12.1 MB',
          sha256: '1b3dcddf3a0e67f6a3970c16d0142ac51cf431b3483c6aae0543523ce40f4c63',
          url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_ZIP_URL, base, macZipName),
        },
      ],
      notes:
        'Uses native ScreenCaptureKit, VideoToolbox HW H.264, CGEventPost input, and Apple Keychain. Move RemoteX.app to /Applications and allow Screen Recording + Accessibility in System Settings.',
    },
    {
      os: 'windows',
      name: 'Windows',
      subtitle: 'Windows 10 / 11 (x64)',
      architecture: 'x86_64',
      availability: 'available',
      badge: 'Available',
      badgeTone: 'ok',
      primaryOption: {
        id: 'windows-nsis',
        label: 'Download for Windows (.exe)',
        shortLabel: 'Download .exe',
        format: 'NSIS Installer (.exe)',
        fileName: winExeName,
        sizeLabel: '9.8 MB',
        sha256: 'f481680b5e7dd0a828eb8593acadba1b1fd4244077bb6fe43052c711340a9f4e',
        url: resolveUrl(process.env.NEXT_PUBLIC_WINDOWS_DOWNLOAD_URL, base, winExeName),
      },
      secondaryOptions: [
        {
          id: 'windows-msi',
          label: 'Enterprise MSI Package',
          shortLabel: 'Download .msi',
          format: 'MSI (.msi)',
          fileName: winMsiName,
          sizeLabel: '13.6 MB',
          sha256: '03c246feadb93caa9a8a60c07fe639ad0d14b0280e1df13cf07aaef462ea3647',
          url: resolveUrl(process.env.NEXT_PUBLIC_WINDOWS_MSI_URL, base, winMsiName),
        },
      ],
      notes:
        'Includes WebView2 bootstrapper, DXGI Desktop Duplication capture, Media Foundation H.264 encoding, and Windows DPAPI credential storage. Built natively on Windows x64.',
    },
    {
      os: 'linux',
      name: 'Linux',
      subtitle: 'Ubuntu, Debian, Fedora (x64)',
      architecture: 'x86_64',
      availability: 'preview',
      badge: 'Preview',
      badgeTone: 'info',
      primaryOption: {
        id: 'linux-deb',
        label: 'Ubuntu / Debian (.deb)',
        shortLabel: 'Download .deb',
        format: 'DEB (.deb)',
        fileName: linuxDebName,
        sizeLabel: '16.2 MB',
        sha256: '640e3edfb227d158c2a3129db6fe0532eb45c339a45ae733f6a11cacce5c3628',
        url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_DEB_URL, base, linuxDebName),
      },
      secondaryOptions: [
        {
          id: 'linux-rpm',
          label: 'Fedora (.rpm)',
          shortLabel: 'Download .rpm',
          format: 'RPM (.rpm)',
          fileName: linuxRpmName,
          sizeLabel: '16.2 MB',
          sha256: 'acd4902e2b8f6a40ba2fcbc055cb8aed22819109e721c2bf078ae552d2b7c554',
          url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_RPM_URL, base, linuxRpmName),
        },
        {
          id: 'linux-appimage',
          label: 'Universal AppImage',
          shortLabel: 'Download .AppImage',
          format: 'AppImage (x86_64)',
          fileName: linuxAppImageName,
          sizeLabel: '89.2 MB',
          sha256: '8f99bcc574d34d601b40b450e7b20a678eaf2c7b0baf00222cdb01b2387cf542',
          url: resolveUrl(process.env.NEXT_PUBLIC_LINUX_APPIMAGE_URL, base, linuxAppImageName),
        },
      ],
      notes:
        'Targets WebKitGTK 4.1, PipeWire + XDG Desktop Portal (Wayland), and x11rb (X11). Published as a preview build while physical Linux GPU validation continues.',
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
