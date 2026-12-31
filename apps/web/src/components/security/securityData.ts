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
    shortLabel: 'Device Identity',
    badge: 'OS-Protected Storage',
    title: 'Verified Device Identity',
    subtitle: 'Hardware-backed device keys anchor every trust decision.',
    description:
      'Every RemoteX client generates a unique cryptographic device identity stored inside the operating system’s protected credential store. Registration, connections, and key rotations all require live device verification.',
    threatMitigated: 'Prevents device spoofing, credential theft, and impersonation.',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D frosted crystal security shield with padlock',
    controls: [
      'Private credentials remain exclusively inside OS-protected storage',
      'Live device verification protects sign-in, session setup, and key rotation',
      'Revoked device identities are immediately blocked from connecting',
    ],
  },
  {
    id: 'media',
    number: '2',
    shortLabel: 'Encrypted Media',
    badge: 'End-to-End Encrypted',
    title: 'End-to-End Encrypted Sessions',
    subtitle: 'Verified peer binding protects active remote sessions in transit.',
    description:
      'Session handshakes are cryptographically tied to the approved peer devices before streaming begins. Encrypted media flows directly peer-to-peer whenever network paths permit.',
    threatMitigated: 'Prevents man-in-the-middle interception during session setup and streaming.',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D stacked performance microchip with golden lightning bolt',
    controls: [
      'Sessions are verified and bound to explicitly approved peer devices',
      'Direct peer-to-peer connections encrypted end-to-end in transit',
      'Zero server-side storage of screen pixels, keystrokes, or clipboard text',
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
      'Honors built-in macOS, Windows, and Linux system privacy prompts',
      'One-click disconnect immediately terminates the active peer session',
    ],
  },
  {
    id: 'relay',
    number: '4',
    shortLabel: 'Protected Relay',
    badge: 'Abuse Protection',
    title: 'Protected Global Relay Fallback',
    subtitle: 'Abuse-resistant fallback only when strict networks block direct paths.',
    description:
      'When corporate firewalls prevent direct peer-to-peer connectivity, RemoteX routes traffic through short-lived, protected relay sessions with strict network filtering to prevent misuse.',
    threatMitigated: 'Prevents unauthorized network probing and relay abuse.',
    icon: '/images/features-rx-chip.webp',
    iconAlt: '3D layered metallic RemoteX RX processor chip',
    controls: [
      'Short-lived, per-session credentials protect relay access',
      'Outbound network filtering blocks private internal network targeting',
      'Media remains encrypted end-to-end even when routed through a relay',
    ],
  },
  {
    id: 'isolation',
    number: '5',
    shortLabel: 'Data Isolation',
    badge: 'Tamper-Resistant Logs',
    title: 'Tenant Isolation & Audit Logs',
    subtitle: 'Strict account boundaries and immutable metadata-only audit trails.',
    description:
      'Account and device metadata are strictly isolated per user and organization, while connection audit records are protected against silent modification or deletion.',
    threatMitigated: 'Prevents cross-account data exposure and audit log tampering.',
    icon: '/images/icon-3d-clipboard.webp',
    iconAlt: '3D frosted glass clipboard representing immutable audit logs',
    controls: [
      'Strict isolation keeps user and organization records completely separate',
      'Append-only protection guards connection logs from tampering',
      'Records connection metadata only — never video frames or input contents',
    ],
  },
];

export const ENFORCED_GUARANTEES = [
  'Unique cryptographic device keys stored inside OS-protected storage',
  'Live verification protecting registration, session setup, and key rotation',
  'End-to-end encrypted peer-to-peer sessions bound to approved devices',
  'Explicit host approval dialog and one-click immediate disconnect',
  'Protected relay fallback with short-lived credentials and abuse filtering',
  'Strict account isolation & tamper-resistant metadata-only audit trails',
];

export const EXPLICIT_NON_GOALS = [
  'Never stores screen pixels, session recordings, or desktop screenshots on servers',
  'Never captures or logs remote keystrokes or clipboard text on backend services',
  'Never bypasses built-in macOS, Windows, or Linux system privacy permissions',
  'Never embeds hidden remote backdoors or silent unattended-access overrides',
  'Never displays unverified SOC 2, ISO 27001, or third-party pentest badges',
];

export const SECURITY_FAQS = [
  {
    question: 'Does RemoteX store my screen video or keystrokes?',
    answer:
      'No. RemoteX coordination servers handle account sign-in, online availability, and encrypted setup metadata only. Screen video and input travel directly peer-to-peer whenever network paths permit, and zero pixels or keystrokes are stored on backend servers.',
  },
  {
    question: 'Can a third party impersonate my device during a session?',
    answer:
      'Each session handshake is cryptographically verified against the approved device’s identity before streaming starts. Mismatched or unverified connections are rejected automatically.',
  },
  {
    question: 'Has RemoteX completed an external SOC 2 or third-party penetration test?',
    answer:
      'Not yet. RemoteX is currently in active v0.1.0 release preview. Rather than fabricating compliance badges, we document our security commitments transparently and will publish external audit reports here once completed.',
  },
  {
    question: 'How can I verify that my downloaded installer is authentic?',
    answer:
      'Every published v0.1.0 installer for macOS, Windows, and Linux includes its exact 64-character SHA-256 digest on the Download page (/download#checksums). You can verify locally with shasum -a 256 (macOS/Linux) or Get-FileHash (Windows PowerShell).',
  },
];
