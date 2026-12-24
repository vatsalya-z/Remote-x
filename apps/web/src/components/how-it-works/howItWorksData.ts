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
    subtitle: 'Cryptographic trust starts before a single packet is routed.',
    description:
      'Every RemoteX installation generates a unique Ed25519 keypair stored inside the operating system’s native credential vault. Your private key never leaves the device.',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D frosted crystal security shield with padlock',
    activeNodes: ['viewer', 'host'],
    beamLeftActive: false,
    beamRightActive: false,
    directBeamActive: false,
    protocolBadge: 'Ed25519 · OS Keychain / DPAPI',
    points: [
      'Ed25519 keypair stored in Apple Keychain, Windows DPAPI, or Linux Secret Service',
      'Proof-of-possession signature verified against single-use replay nonces',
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
      'The viewer enters the host’s 9-digit Device ID. The control plane verifies online presence via ephemeral Redis state over TLS/WSS and delivers the signed session invitation.',
    icon: '/images/icon-3d-monitor.webp',
    iconAlt: '3D glossy desktop monitor with cursor',
    activeNodes: ['viewer', 'signaling'],
    beamLeftActive: true,
    beamRightActive: true,
    directBeamActive: false,
    protocolBadge: 'TLS 1.3 · WSS Signaling',
    points: [
      '9-digit Device ID routes the request without exposing email or account PII',
      'Control plane confirms live host presence via ephemeral Redis records',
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
      'The host sees an explicit on-screen approval dialog and grants only the required permissions. OS-native privacy prompts remain fully enforced — never bypassed.',
    icon: '/images/icon-3d-gear.webp',
    iconAlt: '3D sapphire crystal precision gear',
    activeNodes: ['signaling', 'host'],
    beamLeftActive: false,
    beamRightActive: true,
    directBeamActive: false,
    protocolBadge: 'Explicit Consent · OS-Native',
    points: [
      'On-screen host dialog required before screen view or input starts',
      'Honors macOS TCC, Windows UIPI desktop boundaries, and Linux XDG Portals',
      'One-click disconnect revokes the session immediately from the host',
    ],
  },
  {
    id: 'media',
    number: '4',
    shortLabel: 'Encrypted P2P',
    title: 'Signed SDP & Encrypted P2P Media',
    subtitle: 'Direct peer-to-peer WebRTC media — zero screen storage on servers.',
    description:
      'SDP offers and answers carry Ed25519 signatures over DTLS certificate fingerprints so signaling cannot intercept active media. Hardware video flows directly over DTLS-SRTP.',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D stacked performance microchip with golden lightning bolt',
    activeNodes: ['viewer', 'host'],
    beamLeftActive: false,
    beamRightActive: false,
    directBeamActive: true,
    protocolBadge: 'WebRTC · DTLS-SRTP P2P',
    points: [
      'Ed25519-signed SDP binds DTLS fingerprints to verified device keys',
      'Direct P2P WebRTC DTLS-SRTP preferred for responsive low-latency frames',
      'Ephemeral HMAC TURN relay used only when strict firewalls block direct UDP',
    ],
  },
];

export const PLANE_COMPARISON = [
  {
    id: 'signaling',
    badge: 'Metadata Only',
    title: 'Control & Signaling Plane',
    protocol: 'HTTPS / TLS · WebSocket (WSS)',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D crystal shield representing control plane verification',
    description:
      'Coordinates authentication, online presence, session invitations, and signed WebRTC handshake messages — never touches your desktop pixels.',
    bullets: [
      'Verifies Ed25519 device identity & replay nonces',
      'Tracks ephemeral online presence in Redis',
      'Routes signed SDP offers/answers & ICE candidates',
      'Issues 600s ephemeral HMAC TURN credentials when needed',
    ],
    guarantee: 'Never stores screen pixels, keystrokes, or clipboard data.',
    guaranteeTone: 'emerald' as const,
  },
  {
    id: 'media',
    badge: 'Encrypted P2P',
    title: 'Direct Media & Input Plane',
    protocol: 'WebRTC · DTLS-SRTP · DataChannel',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D performance microchip representing encrypted media transport',
    description:
      'Streams hardware-accelerated H.264 desktop video and normalized mouse/keyboard events directly between verified devices whenever network paths permit.',
    bullets: [
      'DTLS fingerprints bound to peer Ed25519 keys',
      'Hardware H.264 via VideoToolbox & Media Foundation',
      'Adaptive congestion pacing & zero-B-frame latency tuning',
      'TURN relay fallback only when symmetric NAT blocks UDP',
    ],
    guarantee: 'Direct peer-to-peer preferred; encrypted end-to-end in DTLS-SRTP.',
    guaranteeTone: 'blue' as const,
  },
];

export const PLATFORM_PERMISSIONS = [
  {
    os: 'macos' as const,
    name: 'macOS',
    subtitle: 'macOS 13+ (Apple Silicon)',
    status: 'Available' as const,
    capture: 'ScreenCaptureKit',
    encode: 'VideoToolbox HW H.264',
    input: 'CGEventPost (Accessibility)',
    keystore: 'Apple Keychain',
    consent:
      'Honors standard macOS TCC Screen Recording and Accessibility prompts in System Settings — zero bypasses.',
  },
  {
    os: 'windows' as const,
    name: 'Windows',
    subtitle: 'Windows 10 / 11 (x64)',
    status: 'Available' as const,
    capture: 'DXGI Desktop Duplication',
    encode: 'Media Foundation H.264',
    input: 'SendInput (UIPI-aware)',
    keystore: 'Windows DPAPI',
    consent:
      'Respects Windows UAC and UIPI desktop boundaries; secure credentials remain encrypted per-user with DPAPI.',
  },
  {
    os: 'linux' as const,
    name: 'Linux',
    subtitle: 'Ubuntu, Debian, Fedora (x64)',
    status: 'Preview' as const,
    capture: 'PipeWire & X11 (x11rb)',
    encode: 'Native HW / SW H.264',
    input: 'XDG Portal / XTest',
    keystore: 'Secret Service',
    consent:
      'Uses XDG Desktop Portal session prompts on Wayland and standard display permissions on X11 while GPU QA continues.',
  },
];

export const HOW_IT_WORKS_FAQS = [
  {
    question: 'Do RemoteX servers ever see or record my screen?',
    answer:
      'No. The RemoteX control plane only routes presence, device identity challenges, and signed WebRTC handshake metadata. Video frames travel directly peer-to-peer over DTLS-SRTP whenever network conditions allow, and nothing is recorded or stored on our servers.',
  },
  {
    question: 'What happens when a firewall blocks direct peer-to-peer UDP?',
    answer:
      'If two devices sit behind restrictive corporate NATs or firewalls that block direct UDP, RemoteX automatically falls back to a hardened TURN relay using short-lived (600-second) HMAC credentials while keeping the media stream encrypted with DTLS-SRTP.',
  },
  {
    question: 'Can someone connect to my computer without my approval?',
    answer:
      'No. Every incoming connection request triggers an explicit host approval dialog. You control whether to accept, reject, or immediately terminate the session at any moment, and OS-native privacy permissions remain enforced.',
  },
  {
    question: 'Why does RemoteX sign WebRTC SDP offers with Ed25519?',
    answer:
      'Standard signaling servers relay SDP metadata. By signing the DTLS certificate fingerprint inside each SDP offer and answer using each device’s Ed25519 key, both peers cryptographically verify they are connecting to the exact device they approved — protecting against signaling-layer tampering.',
  },
];
