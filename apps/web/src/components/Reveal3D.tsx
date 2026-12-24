'use client';

import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

interface Reveal3DProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
}

export function Reveal3D({ children, className = '', delayMs = 0 }: Reveal3DProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Never hide elements already inside or near the initial viewport (LCP-safe).
    if (el.getBoundingClientRect().top <= window.innerHeight * 0.92) return;

    setHidden(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHidden(false);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`rx-reveal-3d ${hidden ? 'rx-reveal-3d-hidden' : ''} ${className}`}
    >
      {children}
    </div>
  );
}
