export interface DefenseLayer {
  id: string;
  number: string;
  shortLabel: string;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  threatMitigated: string;
  icon: string;
  iconAlt: string;
  controls: string[];
}

export const DEFENSE_LAYERS: DefenseLayer[] = [
  {
    id: 'identity',
    number: '1',
    shortLabel: 'Ed25519 Identity',
    badge: 'OS Keychain / DPAPI',
    title: 'Ed25519 Device Identity',
    subtitle: 'Hardware-backed asymmetric keys anchor every device trust decision.',
    description:
      'Every RemoteX client generates a unique Ed25519 keypair stored inside the operating system’s native credential vault. Registration, signaling WebSocket connections, and key rotations all require cryptographic proof-of-possession.',
    threatMitigated: 'Prevents device spoofing, credential theft, and replay attacks.',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D frosted crystal security shield with padlock',
    controls: [
      'Private keys stored in Apple Keychain, Windows DPAPI, or Linux Secret Service',
      'Single-use replay nonces verified on registration, WSS auth, and key rotation',
      'Revoked device identities are immediately rejected from signing challenges',
    ],
  },
  {
    id: 'media',
    number: '2',
    shortLabel: 'Signed DTLS-SRTP',
    badge: 'WebRTC Media Plane',
    title: 'Signed SDP & DTLS-SRTP Media',
    subtitle: 'Cryptographic binding stops signaling proxies from tampering with video.',
    description:
      'WebRTC SDP offers and answers include an Ed25519 signature binding the active DTLS certificate fingerprint to the verified peer key. Encrypted media flows directly peer-to-peer whenever network paths permit.',
    threatMitigated: 'Prevents signaling-layer man-in-the-middle (MITM) interception.',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D stacked performance microchip with golden lightning bolt',
    controls: [
      'Ed25519 signatures bind SDP DTLS fingerprints to approved peer device keys',
      'Direct peer-to-peer WebRTC DTLS-SRTP transport encrypted in transit',
      'Control plane never stores screen pixels, keystrokes, or clipboard data',
    ],
  },
  {
    id: 'consent',
    number: '3',
    shortLabel: 'Host Approval',
    badge: 'Least Privilege',
    title: 'Host Approval & OS Boundaries',
    subtitle: 'Explicit human consent and native OS prompts stay firmly in control.',
    description:
      'No remote viewer can silently attach to a desktop. Every session displays an explicit host approval dialog, enforces OS-native privacy boundaries without bypasses, and supports instant revocation.',
    threatMitigated: 'Prevents silent, unattended, or unauthorized remote control.',
    icon: '/images/icon-3d-gear.webp',
    iconAlt: '3D sapphire crystal precision gear',
    controls: [
      'Explicit on-screen host approval required before session media or input begins',
      'Honors macOS TCC, Windows UAC/UIPI, and Linux XDG Desktop Portal prompts',
      'One-click disconnect immediately terminates the active peer session',
    ],
  },
  {
    id: 'relay',
    number: '4',
    shortLabel: 'Hardened TURN',
    badge: 'SSRF Protection',
    title: 'Hardened TURN Relay Controls',
    subtitle: 'Abuse-resistant fallback only when strict NATs block direct UDP.',
    description:
      'When corporate firewalls prevent direct peer-to-peer connectivity, RemoteX uses short-lived HMAC-authenticated TURN relays configured with strict outbound IP filtering to prevent internal network probing.',
    threatMitigated: 'Prevents LAN pivoting and cloud metadata SSRF abuse.',
    icon: '/images/features-rx-chip.webp',
    iconAlt: '3D layered metallic RemoteX RX processor chip',
    controls: [
      'Ephemeral 600-second HMAC-SHA1 TURN credentials issued per session',
      'Denies loopback, RFC1918 private ranges, and 169.254.0.0/16 metadata IPs',
      'Media payload remains encrypted end-to-end inside DTLS-SRTP through relays',
    ],
  },
  {
    id: 'isolation',
    number: '5',
    shortLabel: 'RLS & Audit Logs',
    badge: 'PostgreSQL RLS',
    title: 'Tenant Isolation & Append-Only Logs',
    subtitle: 'Strict database boundaries and immutable metadata-only audit trails.',
    description:
      'Backend account and device metadata are isolated at the database layer using PostgreSQL Row-Level Security (RLS). Immutable triggers protect audit records against modification or silent deletion.',
    threatMitigated: 'Prevents cross-tenant data leakage and audit log tampering.',
    icon: '/images/icon-3d-clipboard.webp',
    iconAlt: '3D frosted glass clipboard representing immutable audit logs',
    controls: [
      'PostgreSQL Row-Level Security isolates user and organization records',
      'Database triggers enforce append-only immutability on audit_logs',
      'Records connection metadata only — never video frames or input contents',
    ],
  },
];

export const ENFORCED_GUARANTEES = [
  'Ed25519 asymmetric device keys stored inside native OS credential vaults',
  'Single-use replay nonces on authentication and key rotation endpoints',
  'Signed SDP offers binding WebRTC DTLS fingerprints to peer device keys',
  'Explicit host approval dialog and one-click immediate disconnect',
  'Ephemeral 600s HMAC TURN relay credentials with SSRF IP deny lists',
  'PostgreSQL Row-Level Security & append-only metadata audit triggers',
];

export const EXPLICIT_NON_GOALS = [
  'Never stores screen pixels, session recordings, or desktop screenshots on servers',
  'Never captures or logs remote keystrokes or clipboard text on backend services',
  'Never bypasses macOS TCC, Windows UAC/UIPI, or Linux XDG Portal permissions',
  'Never embeds hidden remote backdoors or silent unattended-access overrides',
  'Never displays unverified SOC 2, ISO 27001, or third-party pentest badges',
];

export const SECURITY_FAQS = [
  {
    question: 'Does RemoteX store my screen video or keystrokes?',
    answer:
      'No. RemoteX’s control plane coordinates authentication, device presence, and signed WebRTC handshake metadata only. Screen video and input travel directly peer-to-peer over DTLS-SRTP whenever network paths permit, and zero pixels or keystrokes are stored on backend servers.',
  },
  {
    question: 'Can the signaling server impersonate a host device?',
    answer:
      'SDP offers and answers carry Ed25519 signatures binding the WebRTC DTLS certificate fingerprint to each peer’s registered public key. Peers reject mismatched signatures before establishing media, preventing signaling-layer impersonation.',
  },
  {
    question: 'Has RemoteX completed an external SOC 2 or third-party penetration test?',
    answer:
      'Not yet. RemoteX is currently in active v0.1.0 release preview. Rather than fabricating compliance badges, we document our implemented cryptographic controls transparently and will publish external audit reports here once completed.',
  },
  {
    question: 'How can I verify that my downloaded installer is authentic?',
    answer:
      'Every published v0.1.0 installer for macOS, Windows, and Linux includes its exact 64-character SHA-256 digest on the Download page (/download#checksums). You can verify locally with shasum -a 256 (macOS/Linux) or Get-FileHash (Windows PowerShell).',
  },
];
