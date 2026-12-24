import { useState } from 'react';
import type { PreviewDeviceIdentityDto } from '../types/desktop';

function statusBadge(identity: PreviewDeviceIdentityDto): { label: string; className: string } {
  switch (identity.status) {
    case 'active':
      return {
        label: identity.isPersistent ? 'Active (OS Keystore)' : 'Active',
        className: 'badge badge-ok',
      };
    case 'revoked':
      return { label: 'Revoked', className: 'badge badge-err' };
    case 'keyring_locked':
      return { label: 'Keyring Locked', className: 'badge badge-warn' };
    case 'keyring_unavailable':
      return { label: 'Keyring Unavailable', className: 'badge badge-warn' };
    default:
      return {
        label: identity.isPersistent ? 'Registered' : 'Preview Inactive',
        className: 'badge badge-warn',
      };
  }
}

export function DeviceIdCard({
  identity,
  onRegeneratePreview,
  onRotateKey,
  onRevokeIdentity,
  onReprovisionIdentity,
  busy = false,
}: {
  identity: PreviewDeviceIdentityDto;
  onRegeneratePreview?: () => void;
  onRotateKey?: () => void;
  onRevokeIdentity?: () => void;
  onReprovisionIdentity?: () => void;
  busy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const badge = statusBadge(identity);
  const canManageKeys = identity.status === 'active' && identity.isPersistent;
  const isRevoked = identity.status === 'revoked';

  const handleCopyId = () => {
    const cleanId = identity.formattedDeviceId.replace(/\s+/g, '');
    if (!cleanId || cleanId === '---------') return;
    void navigator.clipboard?.writeText(cleanId).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <section className="card" aria-labelledby="device-id-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="device-id-heading" className="card-title">
          This Device ID
        </h2>
        <span className={badge.className} data-testid="device-identity-status">
          {badge.label}
        </span>
      </div>
      <div className="device-id-value" data-testid="device-id-display">
        {identity.formattedDeviceId}
      </div>
      {identity.keyVersion && identity.keyVersion > 0 ? (
        <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
          Ed25519 Key v{identity.keyVersion} &bull; SHA-256{' '}
          <code>{identity.fingerprintSha256?.slice(0, 16) ?? 'n/a'}</code> &bull;{' '}
          {identity.storageBackend ?? 'OS Keystore'}
        </p>
      ) : null}
      <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
        {identity.notice}
      </p>
      <div className="row-actions">
        {identity.isPersistent && identity.formattedDeviceId !== '--- --- ---' ? (
          <button type="button" className="btn btn-primary" onClick={handleCopyId} disabled={busy}>
            {copied ? 'Copied!' : 'Copy ID'}
          </button>
        ) : null}
        {onRegeneratePreview ? (
          <button type="button" className="btn" onClick={onRegeneratePreview} disabled={busy}>
            Refresh Identity
          </button>
        ) : null}
        {canManageKeys && onRotateKey ? (
          <button type="button" className="btn" onClick={onRotateKey} disabled={busy}>
            Rotate Key
          </button>
        ) : null}
        {canManageKeys && onRevokeIdentity ? (
          <button type="button" className="btn" onClick={onRevokeIdentity} disabled={busy}>
            Revoke Device
          </button>
        ) : null}
        {isRevoked && onReprovisionIdentity ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onReprovisionIdentity}
            disabled={busy}
          >
            Re-provision New Identity
          </button>
        ) : null}
      </div>
    </section>
  );
}
