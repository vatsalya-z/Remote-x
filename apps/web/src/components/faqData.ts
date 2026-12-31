export interface FAQItem {
  question: string;
  answer: string;
}

export const HOMEPAGE_FAQS: FAQItem[] = [
  {
    question: 'What is RemoteX?',
    answer:
      'RemoteX is a cross-platform remote desktop application designed for secure remote access and support across Windows, macOS, and Linux. It combines a Rust native engine, Tauri 2 desktop shell, and WebRTC DTLS-SRTP media transport with explicit host consent.',
  },
  {
    question: 'Which operating systems does RemoteX support?',
    answer:
      'RemoteX v0.1.0 provides desktop installers for macOS 10.15+ (Universal Apple Silicon & Intel), Windows 10/11 (x64), along with Linux preview packages (.deb, .rpm, and AppImage) for Ubuntu, Debian, and Fedora on x86_64.',
  },
  {
    question: 'How does RemoteX establish a connection?',
    answer:
      'Control-plane signaling coordinates connection requests, ICE negotiation, and key verification over TLS/WSS. Once approved, media prefers direct peer-to-peer WebRTC transport, falling back to TURN relay only when strict NAT or firewalls block direct connectivity.',
  },
  {
    question: 'Does RemoteX require host approval?',
    answer:
      'Yes. A 9-digit Device ID is only a lookup handle. Every incoming remote session requires explicit host approval where the host chooses which permissions—such as viewing, mouse and keyboard control, clipboard sync, or file transfer—to allow.',
  },
  {
    question: 'How does RemoteX protect remote sessions?',
    answer:
      'Device identities use Ed25519 keys stored in OS-native keystores, SDP fingerprints are signed to prevent signaling tampering, WebRTC media is encrypted with DTLS-SRTP, and hosts can revoke access immediately mid-session.',
  },
  {
    question: 'Is RemoteX free?',
    answer:
      'Yes, RemoteX offers a Starter Free tier for personal use across up to 2 devices. Additional paid plans for Pro and Business workflows are documented on the Pricing page.',
  },
  {
    question: 'Where can I download RemoteX?',
    answer:
      'You can download official v0.1.0 installers for macOS, Windows, and Linux preview directly from the Download section on this page or from the dedicated /download portal, complete with SHA-256 verification checksums.',
  },
];
