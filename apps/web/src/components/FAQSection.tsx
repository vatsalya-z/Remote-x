'use client';

import { useState } from 'react';
import { ChevronDownIcon } from './BrandMark';
import { HOMEPAGE_FAQS } from './faqData';

export function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" aria-labelledby="faq-heading" className="bg-rx-section/60 py-12 sm:py-14">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <span className="inline-flex rounded-full bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
            FAQ
          </span>
          <h2
            id="faq-heading"
            className="mt-3 text-[26px] font-bold tracking-tight text-rx-navy sm:text-[30px]"
          >
            Frequently asked questions
          </h2>
          <p className="mx-auto mt-1.5 max-w-2xl text-[13.5px] text-rx-body">
            RemoteX is a cross-platform remote desktop application designed for secure remote access
            and support across Windows, macOS, and Linux.
          </p>
        </div>

        <div className="mt-7 divide-y divide-[#E6ECF5] rounded-xl border border-[#E6ECF5] bg-white shadow-[0_2px_10px_rgba(16,24,40,0.03)]">
          {HOMEPAGE_FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            const panelId = `faq-panel-${idx}`;
            const buttonId = `faq-button-${idx}`;
            return (
              <div key={item.question}>
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[14px] font-semibold text-rx-navy transition hover:bg-rx-section/60"
                  >
                    <span>{item.question}</span>
                    <ChevronDownIcon
                      className={`h-4 w-4 shrink-0 text-rx-muted transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-rx-blue' : ''
                      }`}
                    />
                  </button>
                </h3>
                {isOpen ? (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="px-5 pb-4 pr-10 text-[13.5px] leading-relaxed text-rx-body"
                  >
                    {item.answer}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
