'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FeatureCard3D } from './FeatureCard3D';
import { FeatureCategoryNavigation } from './FeatureCategoryNavigation';
import type { FeatureCategoryId } from './featuresData';
import { FEATURE_ITEMS } from './featuresData';
import { usePrefersReducedMotion } from './WebGLGuard';

gsap.registerPlugin(ScrollTrigger);

export function FeatureGrid() {
  const [activeCategory, setActiveCategory] = useState<FeatureCategoryId>('all');
  const sectionRef = useRef<HTMLElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const visibleFeatures = useMemo(() => {
    if (activeCategory === 'all') return FEATURE_ITEMS;
    return FEATURE_ITEMS.filter((item) => item.categories.includes(activeCategory));
  }, [activeCategory]);

  // Initial scroll reveal (runs once)
  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-feature-heading', {
        y: 20,
        opacity: 0,
        duration: 0.6,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 84%',
          once: true,
        },
      });
    }, sectionRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  // Stagger cards cleanly on mount / category filter change
  useEffect(() => {
    if (reducedMotion || !gridRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.rx-feature-card',
        { y: 18, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.45,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      );
    }, gridRef);
    return () => ctx.revert();
  }, [activeCategory, reducedMotion]);

  const handleSelectCategory = (category: FeatureCategoryId) => {
    setActiveCategory(category);
  };

  return (
    <div className="bg-gradient-to-b from-white via-[#F5F8FF]/70 to-white">
      <FeatureCategoryNavigation activeCategory={activeCategory} onSelect={handleSelectCategory} />

      <section
        id="explore-features"
        ref={sectionRef}
        aria-labelledby="explore-features-heading"
        className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8"
      >
        <div className="rx-feature-heading mx-auto max-w-2xl text-center">
          <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
            Core Features
          </span>
          <h2
            id="explore-features-heading"
            className="mt-3 text-[30px] font-bold tracking-tight text-rx-navy sm:text-[36px]"
          >
            Explore RemoteX Features
          </h2>
          <p className="mt-2 text-[14.5px] leading-relaxed text-rx-body">
            A complete set of capabilities for individuals, IT professionals, and businesses.
          </p>
        </div>

        <div
          ref={gridRef}
          role="tabpanel"
          aria-live="polite"
          className="mt-9 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          {visibleFeatures.map((feature) => (
            <FeatureCard3D key={feature.id} feature={feature} />
          ))}
        </div>
      </section>
    </div>
  );
}
