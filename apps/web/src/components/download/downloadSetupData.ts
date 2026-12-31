export type InstallOs = 'macos' | 'windows' | 'linux';

export interface InstallGuide {
  os: InstallOs;
  label: string;
  verifyLabel: string;
  verifyCommand: string;
  steps: { number: string; title: string; detail: string }[];
}

export const INSTALL_GUIDES: Record<InstallOs, InstallGuide> = {
  macos: {
    os: 'macos',
    label: 'macOS',
    verifyLabel: 'Verify Universal DMG checksum (Terminal)',
    verifyCommand: 'shasum -a 256 RemoteX-macOS-Universal.dmg',
    steps: [
      {
        number: '1',
        title: 'Install to Applications',
        detail:
          'Open RemoteX-macOS-Universal.dmg (works on Apple Silicon & Intel, macOS 10.15+) and drag RemoteX.app into /Applications.',
      },
      {
        number: '2',
        title: 'Grant Native Permissions',
        detail:
          'Allow Screen Recording and Accessibility in System Settings (or System Preferences on older macOS) when prompted.',
      },
      {
        number: '3',
        title: 'Share ID & Approve Sessions',
        detail:
          'Share your 9-digit Device ID and explicitly approve every incoming connection request.',
      },
    ],
  },
  windows: {
    os: 'windows',
    label: 'Windows',
    verifyLabel: 'Verify EXE checksum (PowerShell)',
    verifyCommand: 'Get-FileHash RemoteX_0.1.0_x64-setup.exe -Algorithm SHA256',
    steps: [
      {
        number: '1',
        title: 'Run the Native Installer',
        detail:
          'Launch RemoteX_0.1.0_x64-setup.exe (or use the .msi package for managed deployment).',
      },
      {
        number: '2',
        title: 'Automatic Runtime Setup',
        detail:
          'The installer bootstraps WebView2 and initializes your per-user Windows DPAPI key vault.',
      },
      {
        number: '3',
        title: 'Share ID & Approve Sessions',
        detail:
          'Share your 9-digit Device ID and accept or reject incoming remote control requests.',
      },
    ],
  },
  linux: {
    os: 'linux',
    label: 'Linux (Preview)',
    verifyLabel: 'Verify DEB checksum (Terminal)',
    verifyCommand: 'sha256sum RemoteX_0.1.0_amd64.deb',
    steps: [
      {
        number: '1',
        title: 'Install Package Format',
        detail:
          'Install the .deb (Ubuntu/Debian), .rpm (Fedora), or chmod +x the universal .AppImage.',
      },
      {
        number: '2',
        title: 'Allow Display & Portal Access',
        detail:
          'Confirm XDG Desktop Portal / PipeWire prompts on Wayland or standard X11 permissions.',
      },
      {
        number: '3',
        title: 'Preview Testing Feedback',
        detail:
          'Linux builds are published as preview while physical GPU validation continues across distros.',
      },
    ],
  },
};
