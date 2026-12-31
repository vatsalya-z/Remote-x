import { ImageResponse } from 'next/og';

export const alt = 'RemoteX — Secure Cross-Platform Remote Desktop Software';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: 'linear-gradient(135deg, #FFFFFF 0%, #EFF6FF 60%, #DBEAFE 100%)',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            background: 'linear-gradient(135deg, #101828 0%, #155EEF 100%)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: -1,
          }}
        >
          RX
        </div>
        <span style={{ fontSize: 32, fontWeight: 800, color: '#101828', letterSpacing: -0.5 }}>
          RemoteX
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 920 }}>
        <div
          style={{
            display: 'flex',
            alignSelf: 'flex-start',
            padding: '8px 18px',
            borderRadius: 999,
            background: '#FFFFFF',
            border: '1px solid #BFDBFE',
            color: '#155EEF',
            fontSize: 20,
            fontWeight: 600,
          }}
        >
          Secure · Fast · Cross-Platform
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0 14px',
            fontSize: 64,
            lineHeight: 1.08,
            fontWeight: 800,
            color: '#101828',
            letterSpacing: -2,
          }}
        >
          <span>Remote access for</span>
          <span>individuals, teams, and</span>
          <span style={{ color: '#155EEF' }}>businesses.</span>
        </div>
        <div style={{ fontSize: 26, color: '#475467', lineHeight: 1.4 }}>
          Windows · macOS · Linux — Fast, Encrypted Remote Desktop &amp; Support.
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 28,
          fontSize: 20,
          fontWeight: 600,
          color: '#101828',
        }}
      >
        <span>Verified Device Identity</span>
        <span style={{ color: '#94A3B8' }}>·</span>
        <span>Explicit Host Approval</span>
        <span style={{ color: '#94A3B8' }}>·</span>
        <span>End-to-End Encrypted</span>
      </div>
    </div>,
    { ...size },
  );
}
