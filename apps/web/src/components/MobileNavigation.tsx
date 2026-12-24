'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronDownIcon, GlobeIcon } from './BrandMark';
import { DIRECT_NAV_LINKS, NAV_DROPDOWNS } from './navConfig';

interface MobileNavigationProps {
  open: boolean;
  onClose: () => void;
}

export function MobileNavigation({ open, onClose }: MobileNavigationProps) {
  const [expandedId, setExpandedId] = useState<string | null>('product');

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation"
    >
      <div
        className="fixed inset-0 bg-rx-navy/30 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="fixed inset-y-0 right-0 flex w-full max-w-xs flex-col border-l border-rx-border bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-rx-border px-5 py-4">
          <span className="text-sm font-bold text-rx-navy">Menu</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rx-border text-rx-navy hover:bg-rx-section"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 py-4" aria-label="Mobile menu">
          <div className="space-y-1">
            {NAV_DROPDOWNS.map((group) => {
              const isExpanded = expandedId === group.id;
              return (
                <div key={group.id} className="border-b border-rx-border/70 pb-1">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : group.id)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-semibold text-rx-navy hover:bg-rx-section"
                  >
                    <span>{group.label}</span>
                    <ChevronDownIcon
                      className={`h-4 w-4 text-rx-muted transition-transform ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isExpanded ? (
                    <ul className="mb-2 space-y-0.5 pl-3">
                      {group.items.map((item) => (
                        <li key={item.label}>
                          <Link
                            href={item.href}
                            onClick={onClose}
                            className="block rounded-lg px-3 py-2 text-sm text-rx-body hover:bg-rx-blue-light hover:text-rx-blue"
                          >
                            {item.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}

            {DIRECT_NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className="block rounded-lg px-3 py-3 text-sm font-semibold text-rx-navy hover:bg-rx-section"
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-lg bg-rx-section px-3 py-2.5 text-xs text-rx-muted">
            <GlobeIcon className="h-4 w-4 text-rx-body" />
            <span>Language: English (EN)</span>
          </div>
        </nav>

        <div className="space-y-2.5 border-t border-rx-border p-4">
          <Link
            href="/download"
            onClick={onClose}
            className="flex w-full items-center justify-center rounded-xl border border-rx-border bg-white px-4 py-2.5 text-sm font-semibold text-rx-navy hover:bg-rx-section"
          >
            Sign In (Desktop App)
          </Link>
          <Link
            href="/download"
            onClick={onClose}
            className="flex w-full items-center justify-center rounded-xl bg-rx-blue px-4 py-2.5 text-sm font-semibold text-white shadow-rx-cta hover:bg-rx-blue-secondary"
          >
            Get RemoteX Free
          </Link>
        </div>
      </div>
    </div>
  );
}
