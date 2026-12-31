export type LifecycleNodeId = 'viewer' | 'signaling' | 'host';

export interface LifecycleStep {
  id: string;
  number: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  iconAlt: string;
  activeNodes: LifecycleNodeId[];
  beamLeftActive: boolean;
  beamRightActive: boolean;
  directBeamActive: boolean;
  protocolBadge: string;
  points: string[];
}

export const LIFECYCLE_STEPS: LifecycleStep[] = [
  {
    id: 'identity',
    number: '1',
    shortLabel: 'Device Identity',
    title: 'Hardware-Backed Device Identity',
    subtitle: 'Trusted device verification starts before a session begins.',
    description:
      'Every RemoteX installation creates a unique device identity secured inside your operating system’s protected credential store. Your private credentials never leave your device.',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D frosted crystal security shield with padlock',
    activeNodes: ['viewer', 'host'],
    beamLeftActive: false,
    beamRightActive: false,
    directBeamActive: false,
    protocolBadge: 'Verified Keys · OS-Protected Storage',
    points: [
      'Private device credentials stay exclusively inside protected OS storage',
      'Cryptographic device verification prevents impersonation and spoofing',
      'Private keys never upload to RemoteX servers or third-party relays',
    ],
  },
  {
    id: 'request',
    number: '2',
    shortLabel: 'Connection Request',
    title: 'Explicit Connection Request',
    subtitle: 'Lightweight presence lookup without exposing personal data.',
    description:
      'The viewer enters the host’s 9-digit Device ID. Our encrypted coordination service checks online availability and delivers the verified session request without sharing account details.',
    icon: '/images/icon-3d-monitor.webp',
    iconAlt: '3D glossy desktop monitor with cursor',
    activeNodes: ['viewer', 'signaling'],
    beamLeftActive: true,
    beamRightActive: true,
    directBeamActive: false,
    protocolBadge: 'Encrypted Session Lookup',
    points: [
      '9-digit Device ID routes the request without exposing email or personal details',
      'Temporary presence status checks live host availability',
      'Short-lived request tokens expire automatically if unanswered',
    ],
  },
  {
    id: 'approval',
    number: '3',
    shortLabel: 'Host Approval',
    title: 'Host Approval & Least Privilege',
    subtitle: 'The remote device always stays in control of what is shared.',
    description:
      'The host sees an explicit on-screen approval dialog and grants only the required permissions. Built-in OS privacy prompts remain fully enforced — never bypassed.',
    icon: '/images/icon-3d-gear.webp',
    iconAlt: '3D sapphire crystal precision gear',
    activeNodes: ['signaling', 'host'],
    beamLeftActive: false,
    beamRightActive: true,
    directBeamActive: false,
    protocolBadge: 'Explicit Consent · System Permissions',
    points: [
      'On-screen host dialog required before screen view or input starts',
      'Honors built-in macOS, Windows, and Linux system privacy controls',
      'One-click disconnect revokes the session immediately from the host',
    ],
  },
  {
    id: 'media',
    number: '4',
    shortLabel: 'Encrypted P2P',
    title: 'Encrypted Direct Connection',
    subtitle: 'Direct peer-to-peer streaming — zero screen storage on servers.',
    description:
      'Both approved devices verify each other before streaming begins. Hardware-accelerated video and controls flow directly between peers with end-to-end encryption.',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D stacked performance microchip with golden lightning bolt',
    activeNodes: ['viewer', 'host'],
    beamLeftActive: false,
    beamRightActive: false,
    directBeamActive: true,
    protocolBadge: 'End-to-End Encrypted P2P',
    points: [
      'Verified peer binding protects session setup against tampering',
      'Direct peer-to-peer streaming preferred for responsive low-latency frames',
      'Protected global relay fallback only when strict firewalls block direct paths',
    ],
  },
];

export const PLANE_COMPARISON = [
  {
    id: 'signaling',
    badge: 'Metadata Only',
    title: 'Connection Coordination',
    protocol: 'Encrypted Control Channel',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D crystal shield representing session coordination',
    description:
      'Coordinates account sign-in, online status, connection requests, and verified handshake metadata — never touches your desktop pixels.',
    bullets: [
      'Verifies device identity before requests are delivered',
      'Tracks temporary online availability only',
      'Coordinates encrypted session handshake metadata',
      'Issues short-lived relay access only when needed',
    ],
    guarantee: 'Never stores screen pixels, keystrokes, or clipboard data.',
    guaranteeTone: 'emerald' as const,
  },
  {
    id: 'media',
    badge: 'Encrypted P2P',
    title: 'Direct Encrypted Stream',
    protocol: 'Peer-to-Peer Encrypted Media',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D performance microchip representing encrypted media transport',
    description:
      'Streams hardware-accelerated HD desktop video and mouse/keyboard controls directly between verified devices whenever network paths permit.',
    bullets: [
      'Sessions cryptographically bound to approved devices',
      'Hardware-accelerated video for smooth, crisp sessions',
      'Adaptive congestion pacing for low-latency responsiveness',
      'Protected relay fallback only when strict networks block direct connections',
    ],
    guarantee: 'Direct peer-to-peer preferred; encrypted end-to-end in transit.',
    guaranteeTone: 'blue' as const,
  },
];

export const PLATFORM_PERMISSIONS = [
  {
    os: 'macos' as const,
    name: 'macOS',
    subtitle: 'macOS 10.15+ (Apple Silicon & Intel)',
    status: 'Available' as const,
    capture: 'Native Display Capture',
    encode: 'Hardware-Accelerated Video',
    input: 'Permission-Gated Input',
    keystore: 'OS-Protected Storage',
    consent:
      'Honors standard macOS Screen Recording and Accessibility prompts in System Settings — zero bypasses.',
  },
  {
    os: 'windows' as const,
    name: 'Windows',
    subtitle: 'Windows 10 / 11 (x64)',
    status: 'Available' as const,
    capture: 'Native Display Capture',
    encode: 'Hardware-Accelerated Video',
    input: 'Permission-Gated Input',
    keystore: 'OS-Protected Storage',
    consent:
      'Respects standard Windows security prompts and desktop boundaries; device credentials stay protected per user.',
  },
  {
    os: 'linux' as const,
    name: 'Linux',
    subtitle: 'Ubuntu, Debian, Fedora (x64)',
    status: 'Preview' as const,
    capture: 'Native Display Capture',
    encode: 'Adaptive Video Streaming',
    input: 'Permission-Gated Input',
    keystore: 'OS-Protected Storage',
    consent:
      'Uses standard desktop environment display and input permission prompts while cross-distribution validation continues.',
  },
];

export const HOW_IT_WORKS_FAQS = [
  {
    question: 'Do RemoteX servers ever see or record my screen?',
    answer:
      'No. RemoteX coordination servers only handle online presence, device verification, and session setup metadata. Video frames travel directly peer-to-peer over end-to-end encrypted connections whenever network conditions allow, and nothing is recorded or stored on our servers.',
  },
  {
    question: 'What happens when a firewall blocks direct peer-to-peer connections?',
    answer:
      'If two devices sit behind restrictive corporate networks or firewalls that block direct connections, RemoteX automatically routes through a protected global relay using short-lived credentials while keeping the media stream encrypted end-to-end.',
  },
  {
    question: 'Can someone connect to my computer without my approval?',
    answer:
      'No. Every incoming connection request triggers an explicit host approval dialog. You control whether to accept, reject, or immediately terminate the session at any moment, and OS-native privacy permissions remain enforced.',
  },
  {
    question: 'How does RemoteX prevent someone from impersonating a device?',
    answer:
      'Every session handshake is cryptographically tied to each device’s verified identity before streaming begins, so both peers confirm they are connecting to the exact device they approved.',
  },
];
