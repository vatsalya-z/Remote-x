'use client';

import { useState } from 'react';
import { ChevronDownIcon } from '../BrandMark';
import { PRICING_FAQS } from './pricingData';

export function PricingFAQ() {
  const [openIndex, setOpenIndex] = useState<number>(0);

  return (
    <section
      aria-labelledby="pricing-faq-heading"
      className="bg-gradient-to-b from-[#F5F8FF]/60 to-white py-12 sm:py-14"
    >
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
            Pricing FAQ
          </span>
          <h2
            id="pricing-faq-heading"
            className="mt-3 text-balance text-[26px] font-bold tracking-tight text-rx-navy sm:text-[32px]"
          >
            Questions about plans &amp; billing.
          </h2>
        </div>

        <div className="mt-8 space-y-3">
          {PRICING_FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            const panelId = `pricing-faq-panel-${idx}`;
            const buttonId = `pricing-faq-btn-${idx}`;

            return (
              <div
                key={item.question}
                className={`overflow-hidden rounded-2xl border bg-white transition-all duration-200 ${
                  isOpen
                    ? 'border-[#93C5FD] shadow-[0_14px_30px_-18px_rgba(21,94,239,0.28)]'
                    : 'border-[#DCE6F8] hover:border-[#BFDBFE]'
                }`}
              >
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[14.5px] font-semibold text-rx-navy"
                  >
                    <span>{item.question}</span>
                    <ChevronDownIcon
                      className={`h-4 w-4 shrink-0 text-rx-blue transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className="border-t border-[#EFF4FB] px-5 pb-4 pt-3 text-[13.5px] leading-relaxed text-rx-body"
                >
                  {item.answer}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
