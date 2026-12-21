import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'RemoteX commercial terms of service and authorized access policy.',
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-16 space-y-4 text-sm text-slate-700">
      <h1 className="text-3xl font-bold text-slate-900">Terms of Service</h1>
      <p>
        RemoteX must only be used to access devices with explicit authorization of the device owner.
        Unauthorized surveillance, credential harvesting, or TURN relay abuse results in immediate
        device revocation and account termination.
      </p>
    </div>
  );
}
