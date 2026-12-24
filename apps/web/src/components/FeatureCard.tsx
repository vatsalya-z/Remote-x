import type { ReactNode } from 'react';
import { Tilt3DCard } from './Tilt3DCard';

interface FeatureCardProps {
  title: string;
  description: string;
  icon: ReactNode;
}

export function FeatureCard({ title, description, icon }: FeatureCardProps) {
  return (
    <Tilt3DCard
      as="article"
      maxTilt={7}
      className="group h-full rounded-xl border border-[#E6ECF5] bg-white p-5 shadow-[0_6px_22px_-12px_rgba(16,24,40,0.12)] hover:border-[#BFDBFE] hover:shadow-[0_18px_38px_-14px_rgba(21,94,239,0.2)]"
    >
      <div className="relative z-10 [transform:translateZ(18px)]">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DBEAFE] bg-gradient-to-b from-white to-[#EFF6FF] text-rx-blue shadow-[0_6px_14px_-4px_rgba(21,94,239,0.26),inset_0_1px_1px_rgba(255,255,255,0.95)] transition duration-200 group-hover:-translate-y-0.5 group-hover:from-[#2563EB] group-hover:to-rx-blue group-hover:text-white">
          {icon}
        </div>
        <h3 className="mt-4 text-[16px] font-bold tracking-tight text-rx-navy">{title}</h3>
        <p className="mt-1.5 text-[13px] leading-[1.55] text-rx-body">{description}</p>
      </div>
    </Tilt3DCard>
  );
}
