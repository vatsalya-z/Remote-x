'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Tilt3DCard } from '../Tilt3DCard';

type Topic = 'General / Business' | 'Technical Support' | 'Security Disclosure';

const CHANNELS = [
  {
    id: 'support',
    badge: 'General & Business',
    title: 'Support & Licensing',
    email: 'support@remotex.io',
    description: 'Commercial inquiries, operator onboarding, and desktop troubleshooting.',
    icon: '/images/icon-3d-monitor.webp',
    iconAlt: '3D glossy desktop monitor icon',
  },
  {
    id: 'security',
    badge: 'Responsible Disclosure',
    title: 'Security Team',
    email: 'security@remotex.io',
    description: 'Report cryptographic, relay, or privilege-boundary vulnerabilities privately.',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D crystal security shield icon',
  },
  {
    id: 'github',
    badge: 'Public Tracker',
    title: 'GitHub Repository',
    email: null,
    href: 'https://github.com/vatsalya-z/Remote-x/issues',
    description: 'Track v0.1.0 releases, report reproducible bugs, and review published checksums.',
    icon: '/images/icon-3d-folder.webp',
    iconAlt: '3D crystal folder icon',
  },
];

export function ContactClient() {
  const [topic, setTopic] = useState<Topic>('General / Business');
  const [name, setName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [message, setMessage] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const recipient = topic === 'Security Disclosure' ? 'security@remotex.io' : 'support@remotex.io';
  const subject = `[RemoteX] ${topic}${name ? ` — ${name}` : ''}`;
  const formattedBody = [
    `Topic: ${topic}`,
    name ? `Name: ${name}` : null,
    senderEmail ? `Reply-To: ${senderEmail}` : null,
    '',
    message || '(Add your message here)',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const mailtoHref = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(formattedBody)}`;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <>
      <section aria-labelledby="channels-heading" className="bg-white py-12 sm:py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 id="channels-heading" className="sr-only">
            Contact Channels
          </h2>
          <div className="grid items-stretch gap-6 md:grid-cols-3">
            {CHANNELS.map((channel) => (
              <Tilt3DCard
                key={channel.id}
                as="article"
                maxTilt={4.5}
                className="rx-neo-glass-card flex h-full flex-col rounded-2xl p-6"
              >
                <div className="relative z-10 flex h-full flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <span className="inline-flex rounded-full border border-[#DCE6F8] bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-rx-blue">
                      {channel.badge}
                    </span>
                    <Image
                      src={channel.icon}
                      alt={channel.iconAlt}
                      width={48}
                      height={48}
                      unoptimized
                      className="h-12 w-12 select-none object-contain drop-shadow-[0_8px_16px_rgba(21,94,239,0.22)]"
                    />
                  </div>
                  <h3 className="mt-3 text-[18px] font-bold text-rx-navy">{channel.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-rx-body">
                    {channel.description}
                  </p>

                  <div className="mt-auto space-y-2 border-t border-[#E6ECF5] pt-4">
                    {channel.email ? (
                      <>
                        <a
                          href={`mailto:${channel.email}`}
                          className="block font-mono text-[13px] font-semibold text-rx-blue hover:underline"
                        >
                          {channel.email}
                        </a>
                        <button
                          type="button"
                          onClick={() => copyText(channel.id, channel.email!)}
                          className="rounded-lg border border-[#DCE6F8] bg-white px-3 py-1.5 text-[11.5px] font-semibold text-rx-navy transition hover:border-[#93C5FD] hover:text-rx-blue"
                        >
                          {copiedKey === channel.id ? 'Email Copied' : 'Copy Email'}
                        </button>
                      </>
                    ) : (
                      <a
                        href={channel.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-rx-blue hover:underline"
                      >
                        <span>Open GitHub Issues</span>
                        <span aria-hidden="true">&#8599;</span>
                      </a>
                    )}
                  </div>
                </div>
              </Tilt3DCard>
            ))}
          </div>
        </div>
      </section>

      {/* Honest Email Draft Composer */}
      <section
        aria-labelledby="composer-heading"
        className="bg-gradient-to-b from-[#F5F8FF]/70 to-white pb-16 pt-12"
      >
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="rx-neo-glass-card rounded-2xl p-6 sm:p-8">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              Email Draft Composer
            </span>
            <h2
              id="composer-heading"
              className="mt-3 text-[24px] font-bold tracking-tight text-rx-navy sm:text-[28px]"
            >
              Prepare a message for the RemoteX team.
            </h2>
            <p className="mt-1.5 text-[13.5px] text-rx-body">
              Generates a pre-addressed email draft for{' '}
              <code className="font-semibold text-rx-navy">{recipient}</code> in your default mail
              client — nothing is submitted to third-party form processors.
            </p>

            <div className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="contact-topic"
                  className="block text-[12.5px] font-semibold text-rx-navy"
                >
                  Topic
                </label>
                <select
                  id="contact-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value as Topic)}
                  className="mt-1.5 w-full rounded-xl border border-[#DCE6F8] bg-white px-3.5 py-2.5 text-[13.5px] text-rx-navy focus:border-rx-blue focus:outline-none"
                >
                  <option value="General / Business">General / Business</option>
                  <option value="Technical Support">Technical Support</option>
                  <option value="Security Disclosure">Security Disclosure</option>
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="contact-name"
                    className="block text-[12.5px] font-semibold text-rx-navy"
                  >
                    Your Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="mt-1.5 w-full rounded-xl border border-[#DCE6F8] bg-white px-3.5 py-2.5 text-[13.5px] text-rx-navy placeholder:text-slate-400 focus:border-rx-blue focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="contact-email"
                    className="block text-[12.5px] font-semibold text-rx-navy"
                  >
                    Your Email
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    value={senderEmail}
                    onChange={(e) => setSenderEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="mt-1.5 w-full rounded-xl border border-[#DCE6F8] bg-white px-3.5 py-2.5 text-[13.5px] text-rx-navy placeholder:text-slate-400 focus:border-rx-blue focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="contact-message"
                  className="block text-[12.5px] font-semibold text-rx-navy"
                >
                  Message
                </label>
                <textarea
                  id="contact-message"
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share details about your operating system, use case, or security finding..."
                  className="mt-1.5 w-full rounded-xl border border-[#DCE6F8] bg-white px-3.5 py-2.5 text-[13.5px] text-rx-navy placeholder:text-slate-400 focus:border-rx-blue focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
                <a
                  href={mailtoHref}
                  className="rx-btn-3d inline-flex w-full items-center justify-center rounded-xl bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
                >
                  Open Email Draft
                </a>
                <button
                  type="button"
                  onClick={() =>
                    copyText('draft', `To: ${recipient}\nSubject: ${subject}\n\n${formattedBody}`)
                  }
                  className="inline-flex w-full items-center justify-center rounded-xl border border-[#DCE6F8] bg-white px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm transition hover:border-[#93C5FD] hover:text-rx-blue sm:w-auto"
                >
                  {copiedKey === 'draft' ? 'Message Copied' : 'Copy Formatted Message'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
