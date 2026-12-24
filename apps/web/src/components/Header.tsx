'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BrandMark, ChevronDownIcon, GlobeIcon } from './BrandMark';
import { MobileNavigation } from './MobileNavigation';
import { DIRECT_NAV_LINKS, NAV_DROPDOWNS } from './navConfig';
import { NavigationDropdown } from './NavigationDropdown';

export function Header() {
  const pathname = usePathname();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [langOpen, setLangOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const langRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!langOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(event.target as Node)) {
        setLangOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLangOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [langOpen]);

  const isGroupActive = (groupId: string) => {
    if (groupId === 'product') {
      return ['/features', '/how-it-works', '/security'].includes(pathname);
    }
    if (groupId === 'resources') {
      return ['/docs', '/blog'].includes(pathname);
    }
    return false;
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-rx-border bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <BrandMark />

          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
            {NAV_DROPDOWNS.map((group) => (
              <NavigationDropdown
                key={group.id}
                group={group}
                isOpen={openMenu === group.id}
                isActive={isGroupActive(group.id)}
                onToggle={() => setOpenMenu(openMenu === group.id ? null : group.id)}
                onOpen={() => setOpenMenu(group.id)}
                onClose={() => setOpenMenu(null)}
              />
            ))}
            {DIRECT_NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-rx-blue-light text-rx-blue'
                      : 'text-rx-body hover:bg-rx-section hover:text-rx-navy'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2.5 lg:flex">
            <div ref={langRef} className="relative">
              <button
                type="button"
                aria-expanded={langOpen}
                aria-haspopup="menu"
                aria-label="Select language"
                onClick={() => setLangOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-rx-body transition-colors hover:bg-rx-section hover:text-rx-navy"
              >
                <GlobeIcon className="h-4 w-4 text-rx-muted" />
                <span>EN</span>
                <ChevronDownIcon className="h-3.5 w-3.5 text-rx-muted" />
              </button>
              {langOpen ? (
                <div
                  role="menu"
                  aria-label="Language options"
                  className="absolute right-0 top-full z-40 mt-2 w-56 rounded-xl border border-rx-border bg-white p-2 shadow-rx-card-hover"
                >
                  <div
                    role="menuitem"
                    className="flex items-center justify-between rounded-lg bg-rx-blue-light px-3 py-2 text-xs font-semibold text-rx-blue"
                  >
                    <span>English (EN)</span>
                    <span>Active</span>
                  </div>
                  <p className="px-3 pb-1 pt-2 text-[11px] leading-snug text-rx-muted">
                    Additional interface locales are planned for a future release.
                  </p>
                </div>
              ) : null}
            </div>

            <Link
              href="/download"
              className="rounded-lg border border-rx-border bg-white px-3.5 py-2 text-sm font-semibold text-rx-navy transition-colors hover:bg-rx-section"
            >
              Sign In
            </Link>
            <Link
              href="/download"
              className="rounded-lg bg-rx-blue px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rx-blue-secondary"
            >
              Get RemoteX Free
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rx-border text-rx-navy hover:bg-rx-section lg:hidden"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path d="M3 5.5h14M3 10h14M3 14.5h14" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <MobileNavigation open={mobileOpen} onClose={() => setMobileOpen(false)} />
    </>
  );
}
