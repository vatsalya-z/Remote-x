export interface FAQItem {
  question: string;
  answer: string;
}

export const HOMEPAGE_FAQS: FAQItem[] = [
  {
    question: 'What is RemoteX?',
    answer:
      'RemoteX is a cross-platform remote desktop application designed for secure remote access and support across Windows, macOS, and Linux. It combines a lightweight native desktop engine with end-to-end encrypted streaming and explicit host consent.',
  },
  {
    question: 'Which operating systems does RemoteX support?',
    answer:
      'RemoteX v0.1.0 provides desktop installers for macOS 10.15+ (Universal Apple Silicon & Intel), Windows 10/11 (x64), along with Linux preview packages (.deb, .rpm, and AppImage) for Ubuntu, Debian, and Fedora on x86_64.',
  },
  {
    question: 'How does RemoteX establish a connection?',
    answer:
      'An encrypted setup service coordinates connection requests and device verification. Once approved, your session prefers direct peer-to-peer streaming, using a protected relay server only when strict firewalls block a direct path.',
  },
  {
    question: 'Does RemoteX require host approval?',
    answer:
      'Yes. A 9-digit Device ID is only a lookup handle. Every incoming remote session requires explicit host approval where the host chooses which permissions—such as viewing, mouse and keyboard control, clipboard sync, or file transfer—to allow.',
  },
  {
    question: 'How does RemoteX protect remote sessions?',
    answer:
      'Device identities use cryptographic keys stored securely inside your operating system, connections are verified before media starts, remote streams are end-to-end encrypted, and hosts can revoke access immediately mid-session.',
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
