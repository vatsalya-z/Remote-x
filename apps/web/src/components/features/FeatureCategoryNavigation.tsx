'use client';

import { useRef } from 'react';
import type { FeatureCategoryId } from './featuresData';
import { FEATURE_CATEGORIES } from './featuresData';

function CategoryIcon({ id, active }: { id: FeatureCategoryId; active: boolean }) {
  const stroke = active ? 'text-white' : 'text-rx-navy';
  switch (id) {
    case 'all':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <rect x="2.5" y="2.5" width="5" height="5" rx="1.2" />
          <rect x="10.5" y="2.5" width="5" height="5" rx="1.2" />
          <rect x="2.5" y="10.5" width="5" height="5" rx="1.2" />
          <rect x="10.5" y="10.5" width="5" height="5" rx="1.2" />
        </svg>
      );
    case 'performance':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <path
            d="M10 2L4 10h4.8l-.8 6 6-8H9.2L10 2z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'security':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <path
            d="M9 2l5.5 2.2v4.3c0 3.4-2.3 6.2-5.5 7.4-3.2-1.2-5.5-4-5.5-7.4V4.2L9 2z"
            strokeLinejoin="round"
          />
          <path d="M6.8 9l1.6 1.6L11.5 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'connectivity':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <path
            d="M7.5 10.5a3 3 0 004.2 0l2.1-2.1a3 3 0 00-4.2-4.2L8.4 5.4M10.5 7.5a3 3 0 00-4.2 0l-2.1 2.1a3 3 0 004.2 4.2l1.2-1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'productivity':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <path
            d="M2.5 6.2L9 3l6.5 3.2L9 9.5 2.5 6.2zM2.5 9.5L9 12.8l6.5-3.3M2.5 12.5L9 15.8l6.5-3.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'platform':
      return (
        <svg
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          className={`h-4 w-4 shrink-0 ${stroke}`}
          aria-hidden="true"
        >
          <rect x="2.5" y="3.5" width="13" height="9" rx="1.6" />
          <path d="M6.5 15h5M9 12.5V15" strokeLinecap="round" />
        </svg>
      );
  }
}

interface FeatureCategoryNavigationProps {
  activeCategory: FeatureCategoryId;
  onSelect: (category: FeatureCategoryId) => void;
}

export function FeatureCategoryNavigation({
  activeCategory,
  onSelect,
}: FeatureCategoryNavigationProps) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = FEATURE_CATEGORIES.length;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % count;
      const cat = FEATURE_CATEGORIES[next]!;
      onSelect(cat.id);
      buttonRefs.current[next]?.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + count) % count;
      const cat = FEATURE_CATEGORIES[prev]!;
      onSelect(cat.id);
      buttonRefs.current[prev]?.focus();
    }
  };

  return (
    <div className="relative z-10 mx-auto -mt-5 max-w-6xl px-4 sm:px-6 lg:px-8">
      <div
        role="tablist"
        aria-label="Filter features by category"
        className="rx-no-scrollbar flex items-center justify-start gap-2.5 overflow-x-auto py-2 lg:justify-center"
      >
        {FEATURE_CATEGORIES.map((category, idx) => {
          const active = activeCategory === category.id;
          return (
            <button
              key={category.id}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(category.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-200 ${
                active
                  ? 'rx-btn-3d border-[#1D4ED8] bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                  : 'border-[#DCE6F8] bg-white/85 text-rx-navy shadow-[0_6px_18px_-10px_rgba(16,24,40,0.16)] backdrop-blur-md hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white'
              }`}
            >
              <CategoryIcon id={category.id} active={active} />
              <span>{category.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
