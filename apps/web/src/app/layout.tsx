import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://remotex.io'),
  title: {
    default: 'RemoteX | Secure Cross-Platform Remote Desktop Software',
    template: '%s | RemoteX',
  },
  description:
    'Discover RemoteX, a modern remote desktop application designed for secure remote access across Windows, macOS, and Linux. Explore native performance, device identity verification, and permission-first connections.',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
    },
  },
  openGraph: {
    title: 'RemoteX | Secure Cross-Platform Remote Desktop Software',
    description:
      'RemoteX is a cross-platform remote desktop application designed for secure remote access and support across Windows, macOS, and Linux.',
    url: 'https://remotex.io',
    siteName: 'RemoteX',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX | Secure Cross-Platform Remote Desktop Software',
    description:
      'Cross-platform remote desktop built with Rust, Tauri 2, and WebRTC DTLS-SRTP for Windows, macOS, and Linux.',
  },
  icons: {
    icon: '/icon.svg',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="flex min-h-screen flex-col bg-white font-sans text-rx-navy antialiased">
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
