export function NoticeBanner({
  tone = 'warn',
  children,
}: {
  tone?: 'warn' | 'info' | 'ok' | 'err';
  children: React.ReactNode;
}) {
  return (
    <div className={`banner banner-${tone}`} role="status">
      {children}
    </div>
  );
}
