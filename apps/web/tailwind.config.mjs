/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        rx: {
          navy: '#101828',
          blue: '#155EEF',
          'blue-secondary': '#2563EB',
          'blue-light': '#EFF6FF',
          section: '#F8FAFC',
          border: '#E2E8F0',
          body: '#475467',
          muted: '#667085',
          success: '#16A34A',
        },
      },
      boxShadow: {
        'rx-card': '0 1px 2px rgba(16, 24, 40, 0.04), 0 8px 24px -12px rgba(16, 24, 40, 0.08)',
        'rx-card-hover':
          '0 4px 12px rgba(16, 24, 40, 0.06), 0 18px 36px -14px rgba(21, 94, 239, 0.14)',
        'rx-device': '0 24px 60px -20px rgba(16, 24, 40, 0.28)',
        'rx-cta': '0 12px 32px -12px rgba(21, 94, 239, 0.45)',
      },
    },
  },
  plugins: [],
};
