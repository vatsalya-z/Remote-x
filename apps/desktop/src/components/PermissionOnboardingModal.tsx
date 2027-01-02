import { useEffect, useState } from 'react';
import type { PermissionRequirementDto } from '../types/desktop';

export interface PermissionOnboardingModalProps {
  permissions: PermissionRequirementDto[];
  onAllowPermission: (permissionId: string) => Promise<void>;
  onOpenSettings: (permissionId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onDismiss: () => void;
}

function describePermission(perm: PermissionRequirementDto): {
  title: string;
  description: string;
  icon: 'screen' | 'input' | 'shield';
} {
  if (perm.id === 'macos_screen_recording') {
    return {
      title: 'Screen Recording',
      description: 'Lets approved remote devices view your Mac screen.',
      icon: 'screen',
    };
  }
  if (perm.id === 'macos_accessibility') {
    return {
      title: 'Accessibility Control',
      description: 'Lets approved remote devices control your mouse and keyboard.',
      icon: 'input',
    };
  }
  return {
    title: perm.label,
    description: perm.detail,
    icon: 'shield',
  };
}

function PermissionIcon({ kind }: { kind: 'screen' | 'input' | 'shield' }) {
  if (kind === 'screen') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} width="20" height="20" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2.5" />
        <path d="M8 20h8M12 16v4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'input') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} width="20" height="20" aria-hidden="true">
        <path d="M5 3l14 9-6 1.5L9.5 19 5 3z" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} width="20" height="20" aria-hidden="true">
      <path d="M12 3l7 2.8v5.2c0 4.3-2.9 7.9-7 9.4-4.1-1.5-7-5.1-7-9.4V5.8L12 3z" strokeLinejoin="round" />
      <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PermissionOnboardingModal({
  permissions,
  onAllowPermission,
  onOpenSettings,
  onRefresh,
  onDismiss,
}: PermissionOnboardingModalProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [attemptedIds, setAttemptedIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const totalCount = permissions.length;
  const grantedCount = permissions.filter((p) => p.granted === true).length;
  const allGranted = totalCount > 0 && grantedCount === totalCount;
  const nextPending = permissions.find((p) => p.granted !== true) ?? null;
  const progressPct = totalCount > 0 ? Math.round((grantedCount / totalCount) * 100) : 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  // Live poll so the moment a user toggles the switch in System Settings,
  // the badge turns green automatically without manual refreshing.
  useEffect(() => {
    if (allGranted) return;
    const timer = window.setInterval(() => {
      void onRefresh();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [allGranted, onRefresh]);

  // Auto-close shortly after all permissions are granted.
  useEffect(() => {
    if (!allGranted) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [allGranted, onDismiss]);

  const handleAllow = async (permissionId: string) => {
    setBusyId(permissionId);
    setActionError(null);
    setAttemptedIds((prev) => ({ ...prev, [permissionId]: true }));
    try {
      await onAllowPermission(permissionId);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to request permission.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenSettings = async (permissionId: string) => {
    setActionError(null);
    try {
      await onOpenSettings(permissionId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to open System Settings.');
    }
  };

  return (
    <div className="rx-perm-backdrop" role="presentation">
      <div
        className="rx-perm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rx-perm-modal-title"
      >
        <div className="rx-perm-header">
          <div className="rx-perm-hero-icon" aria-hidden="true">
            <PermissionIcon kind="shield" />
          </div>
          <div className="rx-perm-header-copy">
            <h2 id="rx-perm-modal-title">Quick Permission Setup</h2>
            <p>
              Allow these permissions once so approved devices can view and control this Mac
              smoothly.
            </p>
          </div>
        </div>

        <div className="rx-perm-progress-wrap">
          <div className="rx-perm-progress-meta">
            <span>
              {grantedCount} of {totalCount} Allowed
            </span>
            <span>{allGranted ? 'Ready' : 'Auto-detecting changes...'}</span>
          </div>
          <div
            className="rx-perm-progress"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="rx-perm-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {allGranted ? (
          <div className="rx-perm-all-ok" role="status">
            <strong>All Permissions Granted!</strong> RemoteX is ready to connect.
          </div>
        ) : null}

        {actionError ? (
          <div className="rx-perm-error" role="alert">
            {actionError}
          </div>
        ) : null}

        <div className="rx-perm-list">
          {permissions.map((perm) => {
            const info = describePermission(perm);
            const granted = perm.granted === true;
            const attempted = Boolean(attemptedIds[perm.id]);
            const isBusy = busyId === perm.id;

            return (
              <div
                key={perm.id}
                className={`rx-perm-row${granted ? ' granted' : ''}`}
              >
                <div className="rx-perm-row-main">
                  <div className="rx-perm-row-icon" aria-hidden="true">
                    <PermissionIcon kind={info.icon} />
                  </div>
                  <div className="rx-perm-row-copy">
                    <div className="rx-perm-row-title">{info.title}</div>
                    <div className="rx-perm-row-desc">{info.description}</div>
                    {!granted && attempted ? (
                      <div className="rx-perm-row-tip">
                        Enable RemoteX in System Settings &mdash; we detect it automatically.
                      </div>
                    ) : null}
                  </div>
                  <div className="rx-perm-row-actions">
                    {granted ? (
                      <span className="rx-perm-badge-ok">&#10003; Allowed</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary rx-perm-allow-btn"
                          disabled={busyId !== null}
                          onClick={() => void handleAllow(perm.id)}
                        >
                          {isBusy ? 'Allowing...' : 'Allow'}
                        </button>
                        {attempted ? (
                          <button
                            type="button"
                            className="btn rx-perm-settings-btn"
                            onClick={() => void handleOpenSettings(perm.id)}
                          >
                            Open Settings
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rx-perm-footer">
          {allGranted ? (
            <button type="button" className="btn btn-primary" onClick={onDismiss}>
              Continue to RemoteX
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onDismiss}>
                Remind me later
              </button>
              {nextPending ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyId !== null}
                  onClick={() => void handleAllow(nextPending.id)}
                >
                  Allow Next Permission
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
