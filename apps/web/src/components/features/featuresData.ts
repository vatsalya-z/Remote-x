export type FeatureCategoryId =
  'all' | 'performance' | 'security' | 'connectivity' | 'productivity' | 'platform';

export type FeatureIconId =
  | 'monitor'
  | 'chip'
  | 'shield'
  | 'folder'
  | 'clipboard'
  | 'monitors'
  | 'headset'
  | 'platforms'
  | 'gear';

export interface FeatureCategory {
  id: FeatureCategoryId;
  label: string;
}

export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  details: string;
  categories: Exclude<FeatureCategoryId, 'all'>[];
  icon: FeatureIconId;
  href: string;
  linkLabel: string;
  status?: 'Coming Soon' | 'Preview';
}

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  { id: 'all', label: 'All Features' },
  { id: 'performance', label: 'Performance' },
  { id: 'security', label: 'Security' },
  { id: 'connectivity', label: 'Connectivity' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'platform', label: 'Platform' },
];

export const FEATURE_ITEMS: FeatureItem[] = [
  {
    id: 'remote-desktop-control',
    title: 'Remote Desktop Control',
    description:
      'Access and control your devices remotely with a smooth and responsive experience.',
    details: 'Built on native screen capture and OS-level input injection with explicit consent.',
    categories: ['performance', 'productivity'],
    icon: 'monitor',
    href: '/how-it-works',
    linkLabel: 'See how remote sessions work',
  },
  {
    id: 'high-performance-streaming',
    title: 'High-Performance Streaming',
    description:
      'Designed around hardware-assisted video processing and low-latency direct transport for responsive remote connections.',
    details: 'Uses hardware-accelerated encoding and adaptive frame pacing for smooth HD sessions.',
    categories: ['performance'],
    icon: 'chip',
    href: '/docs',
    linkLabel: 'Read streaming documentation',
  },
  {
    id: 'end-to-end-security',
    title: 'End-to-End Security',
    description:
      'Device identity verification, encrypted connections, and explicit host approval help protect remote sessions.',
    details: 'Verified device keys paired with encrypted transport and zero server screen storage.',
    categories: ['security'],
    icon: 'shield',
    href: '/security',
    linkLabel: 'Explore security architecture',
  },
  {
    id: 'file-transfer',
    title: 'File Transfer',
    description: 'Securely transfer files between connected devices with integrity verification.',
    details: 'Planned capability — awaiting native cross-platform testing before general release.',
    categories: ['productivity', 'connectivity'],
    icon: 'folder',
    href: '/docs',
    linkLabel: 'Track file transfer roadmap',
    status: 'Coming Soon',
  },
  {
    id: 'clipboard-sync',
    title: 'Clipboard Sync',
    description: 'Copy and paste text, links, and files between your connected devices.',
    details: 'Planned capability — native clipboard synchronization is not yet enabled.',
    categories: ['productivity'],
    icon: 'clipboard',
    href: '/docs',
    linkLabel: 'Track clipboard sync roadmap',
    status: 'Coming Soon',
  },
  {
    id: 'multi-monitor-support',
    title: 'Multi-Monitor Support',
    description: 'View and switch between multiple displays on a remote device.',
    details: 'Normalized coordinate mapping across multi-display and HiDPI desktop setups.',
    categories: ['platform', 'productivity'],
    icon: 'monitors',
    href: '/docs',
    linkLabel: 'View multi-monitor guide',
    status: 'Preview',
  },
  {
    id: 'remote-support',
    title: 'Remote Support',
    description: 'Support remote users through permission-based access and controlled sessions.',
    details: 'Unique Device ID pairing keeps hosts in charge of every incoming support request.',
    categories: ['connectivity', 'security'],
    icon: 'headset',
    href: '/how-it-works',
    linkLabel: 'Learn about support sessions',
  },
  {
    id: 'cross-platform',
    title: 'Cross-Platform',
    description:
      'Designed for Windows, macOS, and Linux through platform-specific native integrations.',
    details: 'Available for macOS (Apple Silicon & Intel) and Windows; Linux published as preview.',
    categories: ['platform'],
    icon: 'platforms',
    href: '/download',
    linkLabel: 'Download for your platform',
  },
  {
    id: 'permission-control',
    title: 'Permission Control',
    description:
      'Give hosts control over session access and the permissions granted to remote users.',
    details: 'Explicit host approval, built-in OS privacy prompts, and instant disconnect.',
    categories: ['security', 'connectivity'],
    icon: 'gear',
    href: '/security',
    linkLabel: 'Review permission model',
  },
];

export const ARCHITECTURE_INDICATORS = [
  'High-Performance Native Engine',
  'End-to-End Encrypted Sessions',
  'Lightweight Desktop App',
  'Cross-Platform Support',
];
