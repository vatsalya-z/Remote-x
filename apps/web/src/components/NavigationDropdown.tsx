'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { ChevronDownIcon } from './BrandMark';
import type { NavDropdownGroup } from './navConfig';

interface NavigationDropdownProps {
  group: NavDropdownGroup;
  isOpen: boolean;
  isActive: boolean;
  onToggle: () => void;
  onClose: () => void;
  onOpen: () => void;
}

export function NavigationDropdown({
  group,
  isOpen,
  isActive,
  onToggle,
  onClose,
  onOpen,
}: NavigationDropdownProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const openedByHoverRef = useRef(false);
  const menuId = `nav-menu-${group.id}`;

  useEffect(() => {
    if (!isOpen) {
      openedByHoverRef.current = false;
      return;
    }
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        openedByHoverRef.current = false;
        onClose();
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        openedByHoverRef.current = false;
        onClose();
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  const handleMouseEnter = () => {
    if (!isOpen) {
      openedByHoverRef.current = true;
    }
    onOpen();
  };

  const handleMouseLeave = () => {
    if (openedByHoverRef.current) {
      openedByHoverRef.current = false;
      onClose();
    }
  };

  const handleClick = () => {
    // If hover just opened the menu, clicking pins it open rather than immediately closing it.
    if (isOpen && openedByHoverRef.current) {
      openedByHoverRef.current = false;
      return;
    }
    openedByHoverRef.current = false;
    onToggle();
  };

  const handleButtonKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openedByHoverRef.current = false;
      onOpen();
      window.setTimeout(() => itemRefs.current[0]?.focus(), 0);
    }
  };

  const handleItemKeyDown = (event: React.KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const count = group.items.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      itemRefs.current[(index + 1) % count]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      itemRefs.current[(index - 1 + count) % count]?.focus();
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
        onClick={handleClick}
        onKeyDown={handleButtonKeyDown}
        className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          isActive || isOpen
            ? 'bg-rx-blue-light text-rx-blue'
            : 'text-rx-body hover:bg-rx-section hover:text-rx-navy'
        }`}
      >
        <span>{group.label}</span>
        <ChevronDownIcon
          className={`h-3.5 w-3.5 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label={`${group.label} submenu`}
          className="absolute left-0 top-full z-40 pt-2"
        >
          <div className="w-72 rounded-2xl border border-rx-border bg-white p-2 shadow-rx-card-hover">
            {group.items.map((item, index) => (
              <Link
                key={item.label}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                role="menuitem"
                href={item.href}
                onClick={onClose}
                onKeyDown={(e) => handleItemKeyDown(e, index)}
                className="block rounded-xl px-3.5 py-2.5 transition-colors hover:bg-rx-blue-light focus:bg-rx-blue-light focus:outline-none"
              >
                <p className="text-sm font-semibold text-rx-navy">{item.label}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-rx-muted">{item.description}</p>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
