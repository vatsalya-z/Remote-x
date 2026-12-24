import type { ReactNode } from 'react';
import { Tilt3DCard } from './Tilt3DCard';

interface UseCaseCardProps {
  id: string;
  title: string;
  description: string;
  icon: ReactNode;
}

export function UseCaseCard({ id, title, description, icon }: UseCaseCardProps) {
  return (
    <Tilt3DCard
      as="article"
      id={id}
      maxTilt={6}
      className="group h-full scroll-mt-24 rounded-xl border border-[#E6ECF5] bg-white p-5 shadow-[0_6px_22px_-12px_rgba(16,24,40,0.12)] hover:border-[#BFDBFE] hover:shadow-[0_18px_38px_-14px_rgba(21,94,239,0.18)]"
    >
      <div className="relative z-10 [transform:translateZ(16px)]">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DBEAFE] bg-gradient-to-b from-white to-[#EFF6FF] text-rx-blue shadow-[0_6px_14px_-4px_rgba(21,94,239,0.22),inset_0_1px_1px_rgba(255,255,255,0.95)] transition duration-200 group-hover:from-[#2563EB] group-hover:to-rx-blue group-hover:text-white">
          {icon}
        </span>
        <h3 className="mt-3.5 text-[15px] font-bold text-rx-navy">{title}</h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-rx-body">{description}</p>
      </div>
    </Tilt3DCard>
  );
}
