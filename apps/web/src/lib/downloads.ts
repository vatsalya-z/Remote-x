export type ClientOs = 'windows' | 'macos' | 'linux' | 'unknown';

export type ClientArch = 'arm64' | 'x86_64' | 'unknown';

export type PlatformAvailability = 'available' | 'preview' | 'pending' | 'coming_soon';

export interface ClientDeviceInfo {
  os: ClientOs;
  arch: ClientArch;
  isMobile: boolean;
  deviceLabel: string;
  recommendationTitle: string;
  recommendationReason: string;
  cardBadgeLabel: string;
}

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
  const macDmgName = 'RemoteX-macOS-Universal.dmg';
  const macZipName = 'RemoteX-macOS-Universal.zip';
  const linuxDebName = `RemoteX_${v}_amd64.deb`;
  const linuxRpmName = `RemoteX-${v}-1.x86_64.rpm`;
  const linuxAppImageName = `RemoteX_${v}_amd64.AppImage`;

  return [
    {
      os: 'macos',
      name: 'macOS',
      subtitle: 'macOS 10.15+ (Apple Silicon & Intel)',
      architecture: 'arm64 + x86_64',
      availability: 'available',
      badge: 'Available',
      badgeTone: 'ok',
      primaryOption: {
        id: 'macos-dmg',
        label: 'Download for macOS (Universal .dmg)',
        shortLabel: 'Download .dmg',
        format: 'Universal DMG (.dmg)',
        fileName: macDmgName,
        sizeLabel: '21.0 MB',
        sha256: '3411d8292b9724c2f4000230a4a2fbb96cdf880117b0ce2eec7b29c6b579a929',
        url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_DOWNLOAD_URL, base, macDmgName),
      },
      secondaryOptions: [
        {
          id: 'macos-zip',
          label: 'Portable Universal Archive (.zip)',
          shortLabel: 'Portable .zip',
          format: 'ZIP (.app bundle)',
          fileName: macZipName,
          sizeLabel: '18.2 MB',
          sha256: 'fde4dd2f761c111ea1a83816f5fb37e2b84266a0cc7518df7c76bde8f386f761',
          url: resolveUrl(process.env.NEXT_PUBLIC_MACOS_ZIP_URL, base, macZipName),
        },
      ],
      notes:
        'Single Universal binary for Apple Silicon (M1–M4) and Intel Macs running macOS 10.15+. Uses ScreenCaptureKit (12.3+) with CGDisplayStream fallback (10.15–12.2), VideoToolbox H.264, CGEventPost input, and Apple Keychain.',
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
        sha256: '5c7a92ff8bf481d3a155cce8fb28f50ad0d00ca77e15be32a05b3ea41ea93bdd',
        url: resolveUrl(process.env.NEXT_PUBLIC_WINDOWS_DOWNLOAD_URL, base, winExeName),
      },
      secondaryOptions: [
        {
          id: 'windows-msi',
          label: 'Enterprise MSI Package',
          shortLabel: 'Download .msi',
          format: 'MSI (.msi)',
          fileName: winMsiName,
          sizeLabel: '13.5 MB',
          sha256: 'e0ecfa842e6667495304cccb0325485ea0a24ea42f87eb0bbbf11a1d4108d4e8',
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

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
    mobile?: boolean;
    getHighEntropyValues?: (hints: string[]) => Promise<{
      architecture?: string;
      bitness?: string;
      platform?: string;
    }>;
  };
}

function buildDeviceInfo(os: ClientOs, arch: ClientArch, isMobile: boolean): ClientDeviceInfo {
  if (isMobile) {
    return {
      os,
      arch,
      isMobile: true,
      deviceLabel: 'Mobile Browser',
      recommendationTitle: 'Desktop installer required',
      recommendationReason:
        'You are browsing on a mobile device. Open this page on your Mac, Windows, or Linux computer to install RemoteX.',
      cardBadgeLabel: 'Desktop Only',
    };
  }

  if (os === 'macos') {
    const chipLabel =
      arch === 'arm64'
        ? 'macOS (Apple Silicon)'
        : arch === 'x86_64'
          ? 'macOS (Intel)'
          : 'macOS';
    const recommendationReason =
      arch === 'arm64'
        ? 'Universal installer runs natively on your Apple Silicon Mac (and Intel Macs on macOS 10.15+).'
        : arch === 'x86_64'
          ? 'Universal installer runs natively on your Intel Mac (macOS 10.15+ Catalina through latest macOS).'
          : 'Universal installer works natively on every Apple Silicon and Intel Mac (macOS 10.15+).';
    return {
      os: 'macos',
      arch,
      isMobile: false,
      deviceLabel: chipLabel,
      recommendationTitle: 'Recommended for your Mac',
      recommendationReason,
      cardBadgeLabel: 'Recommended for your Mac',
    };
  }

  if (os === 'windows') {
    const isArmWin = arch === 'arm64';
    return {
      os: 'windows',
      arch,
      isMobile: false,
      deviceLabel: isArmWin ? 'Windows (ARM64)' : 'Windows (x64)',
      recommendationTitle: 'Recommended for your Windows PC',
      recommendationReason: isArmWin
        ? 'Windows x64 installer runs on Windows 11 ARM via built-in x64 compatibility.'
        : 'Native Windows 10 / 11 64-bit installer (.exe) with WebView2 bootstrapper and DXGI capture.',
      cardBadgeLabel: 'Recommended for your Windows PC',
    };
  }

  if (os === 'linux') {
    return {
      os: 'linux',
      arch,
      isMobile: false,
      deviceLabel: arch === 'arm64' ? 'Linux (ARM64)' : 'Linux (x64)',
      recommendationTitle: 'Recommended for your Linux PC',
      recommendationReason:
        'Preview Linux packages (.deb, .rpm, .AppImage) for x86_64 Ubuntu, Debian, and Fedora.',
      cardBadgeLabel: 'Recommended for your Linux PC',
    };
  }

  return {
    os: 'unknown',
    arch: 'unknown',
    isMobile: false,
    deviceLabel: 'Desktop',
    recommendationTitle: 'Choose your platform',
    recommendationReason:
      'Pick the native installer for your Mac (Apple Silicon & Intel), Windows 10/11 PC, or Linux desktop.',
    cardBadgeLabel: 'Recommended',
  };
}

function detectArchFromWebGL(): ClientArch {
  if (typeof document === 'undefined') return 'unknown';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl || !('getExtension' in gl)) return 'unknown';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return 'unknown';
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
    if (renderer.includes('apple m') || renderer === 'apple gpu' || renderer.includes('apple gpu')) {
      return 'arm64';
    }
    if (renderer.includes('intel') || renderer.includes('amd') || renderer.includes('radeon')) {
      return 'x86_64';
    }
  } catch {
    // Ignore blocked WebGL probing.
  }
  return 'unknown';
}

function detectIsMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as NavigatorWithUAData).userAgentData;
  if (uaData?.mobile) return true;
  const ua = (navigator.userAgent || '').toLowerCase();
  const isIpadDesktopUa =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  return isIpadDesktopUa || /android|iphone|ipad|ipod|windows phone|mobile/.test(ua);
}

function detectArchSync(os: ClientOs): ClientArch {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = (navigator.userAgent || '').toLowerCase();
  if (os === 'macos') {
    const glArch = detectArchFromWebGL();
    if (glArch !== 'unknown') return glArch;
    if (ua.includes('arm64') || ua.includes('apple silicon')) return 'arm64';
    return 'unknown';
  }
  if (ua.includes('arm64') || ua.includes('aarch64')) return 'arm64';
  if (ua.includes('win64') || ua.includes('x64') || ua.includes('wow64') || ua.includes('x86_64') || ua.includes('amd64')) {
    return 'x86_64';
  }
  return 'unknown';
}

export function detectClientOs(): ClientOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const uaData = (navigator as NavigatorWithUAData).userAgentData;
  const platform = (uaData?.platform || navigator.platform || '').toLowerCase();
  const ua = (navigator.userAgent || '').toLowerCase();

  if (platform.includes('win') || ua.includes('windows')) return 'windows';
  if (platform.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) return 'macos';
  if (platform.includes('linux') || ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'unknown';
}

export function detectClientDeviceSync(): ClientDeviceInfo {
  const isMobile = detectIsMobile();
  const os = isMobile ? 'unknown' : detectClientOs();
  const arch = isMobile ? 'unknown' : detectArchSync(os);
  return buildDeviceInfo(os, arch, isMobile);
}

export async function detectClientDevice(): Promise<ClientDeviceInfo> {
  const syncInfo = detectClientDeviceSync();
  if (syncInfo.isMobile || typeof navigator === 'undefined') {
    return syncInfo;
  }

  const uaData = (navigator as NavigatorWithUAData).userAgentData;
  if (!uaData?.getHighEntropyValues) {
    return syncInfo;
  }

  try {
    const hints = await uaData.getHighEntropyValues(['architecture', 'bitness']);
    const rawArch = (hints.architecture || '').toLowerCase();
    let refinedArch: ClientArch = syncInfo.arch;
    if (rawArch.includes('arm')) {
      refinedArch = 'arm64';
    } else if (rawArch.includes('x86')) {
      refinedArch = 'x86_64';
    }
    return buildDeviceInfo(syncInfo.os, refinedArch, false);
  } catch {
    return syncInfo;
  }
}
