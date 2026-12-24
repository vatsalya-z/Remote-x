'use client';

import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';

interface Tilt3DCardProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  glare?: boolean;
  disabled?: boolean;
  as?: 'div' | 'article';
  id?: string;
}

export function Tilt3DCard({
  children,
  className = '',
  maxTilt = 7,
  glare = true,
  disabled = false,
  as = 'div',
  id,
}: Tilt3DCardProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const canTiltRef = useRef<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    canTiltRef.current = !coarse && !reduced;
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const resetTilt = () => {
    const el = elRef.current;
    if (!el) return;
    el.style.setProperty('--rx-rot-x', '0deg');
    el.style.setProperty('--rx-rot-y', '0deg');
    el.style.setProperty('--rx-glare-opacity', '0');
  };

  useEffect(() => {
    if (disabled) resetTilt();
  }, [disabled]);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || !canTiltRef.current || !elRef.current) return;
    const rect = elRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 2 * maxTilt;
    const rotX = (0.5 - py) * 2 * maxTilt;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      const el = elRef.current;
      if (!el) return;
      el.style.setProperty('--rx-rot-x', `${rotX.toFixed(2)}deg`);
      el.style.setProperty('--rx-rot-y', `${rotY.toFixed(2)}deg`);
      if (glare) {
        el.style.setProperty('--rx-glare-x', `${(px * 100).toFixed(1)}%`);
        el.style.setProperty('--rx-glare-y', `${(py * 100).toFixed(1)}%`);
        el.style.setProperty('--rx-glare-opacity', '1');
      }
    });
  };

  const Tag = as;

  return (
    <Tag
      ref={elRef}
      id={id}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      className={`rx-tilt-surface ${className}`}
    >
      {glare ? <span className="rx-tilt-glare" aria-hidden="true" /> : null}
      {children}
    </Tag>
  );
}
