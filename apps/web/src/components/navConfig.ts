export interface NavDropdownItem {
  label: string;
  description: string;
  href: string;
}

export interface NavDropdownGroup {
  id: 'product' | 'solutions' | 'resources';
  label: string;
  items: NavDropdownItem[];
}

export const NAV_DROPDOWNS: NavDropdownGroup[] = [
  {
    id: 'product',
    label: 'Product',
    items: [
      {
        label: 'Features',
        description: 'Smooth HD streaming, multi-monitor, and input controls.',
        href: '/features',
      },
      {
        label: 'How It Works',
        description: 'Three-step permission-first remote connection flow.',
        href: '/how-it-works',
      },
      {
        label: 'Security',
        description: 'Verified device identity and end-to-end encrypted sessions.',
        href: '/security',
      },
      {
        label: 'Platform Support',
        description: 'Native integration across Windows, macOS, and Linux.',
        href: '/#platforms',
      },
    ],
  },
  {
    id: 'solutions',
    label: 'Solutions',
    items: [
      {
        label: 'For Individuals',
        description: 'Securely access your own computers from anywhere.',
        href: '/#use-case-personal',
      },
      {
        label: 'For IT Support',
        description: 'Assist users with explicit approval and clear permissions.',
        href: '/#use-case-it-support',
      },
      {
        label: 'For Teams',
        description: 'Cross-OS collaboration across distributed engineering teams.',
        href: '/#use-case-teams',
      },
      {
        label: 'For Business',
        description: 'A foundation for remote support operations and auditability.',
        href: '/#use-case-business',
      },
    ],
  },
  {
    id: 'resources',
    label: 'Resources',
    items: [
      {
        label: 'Documentation',
        description: 'Setup guides, OS permissions, and relay configuration.',
        href: '/docs',
      },
      {
        label: 'Security Architecture',
        description: 'Device verification, privacy controls, and encrypted sessions.',
        href: '/security',
      },
      {
        label: 'Engineering Updates',
        description: 'Release milestones and performance improvements.',
        href: '/blog',
      },
      {
        label: 'Blog',
        description: 'Product releases, security commitments, and remote access guides.',
        href: '/blog',
      },
    ],
  },
];

export const DIRECT_NAV_LINKS = [
  { label: 'Pricing', href: '/pricing' },
  { label: 'Download', href: '/download' },
];
