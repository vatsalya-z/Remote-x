import { useEffect, useState } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import { fetchAiStatus, submitTroubleshootQuestion } from '../../services/controlPlaneApi';
import { collectLocalHealthSnapshot } from '../../services/tauriBridge';
import type {
  AiServiceStatusDto,
  LocalHealthSnapshotDto,
  PreviewDeviceIdentityDto,
  SystemInfoDto,
  TroubleshootResultDto,
} from '../../types/desktop';

interface DiagnosticsScreenProps {
  systemInfo: SystemInfoDto;
  identity: PreviewDeviceIdentityDto;
  accessToken: string | null;
}

const SUGGESTED_QUESTIONS = [
  'Why is screen sharing not working?',
  'Why is my device offline?',
  'Why is my remote connection slow?',
  'Why is my device showing a permission error?',
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'Unavailable';
  const gib = bytes / 1024 ** 3;
  return `${gib.toFixed(1)} GiB`;
}

export function DiagnosticsScreen({ systemInfo, identity, accessToken }: DiagnosticsScreenProps) {
  const [snapshot, setSnapshot] = useState<LocalHealthSnapshotDto | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiServiceStatusDto | null>(null);
  const [question, setQuestion] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<TroubleshootResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) {
      setAiStatus(null);
      return;
    }
    let cancelled = false;
    void fetchAiStatus(accessToken)
      .then((s) => {
        if (!cancelled) setAiStatus(s);
      })
      .catch(() => {
        if (!cancelled) setAiStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  async function handleCollectSnapshot() {
    setCollecting(true);
    setError(null);
    try {
      const next = await collectLocalHealthSnapshot();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect local metrics.');
    } finally {
      setCollecting(false);
    }
  }

  async function handleTroubleshoot(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!accessToken) {
      setError('Sign in on the Account screen to query backend diagnostics.');
      return;
    }
    if (!consent) {
      setError('Diagnostic inspection consent is required before submitting troubleshooting data.');
      return;
    }
    setSubmitting(true);
    try {
      const osVal =
        systemInfo.os === 'windows' || systemInfo.os === 'macos' || systemInfo.os === 'linux'
          ? systemInfo.os
          : undefined;
      const validDeviceUuid =
        identity.deviceUuid && UUID_RE.test(identity.deviceUuid) ? identity.deviceUuid : undefined;
      const basePayload = {
        question,
        consentToInspectDiagnostics: consent,
        os: osVal,
        includeAiExplanation: Boolean(aiStatus?.providerConfigured),
      };
      let res: TroubleshootResultDto;
      try {
        res = await submitTroubleshootQuestion(accessToken, {
          ...basePayload,
          ...(validDeviceUuid ? { deviceUuid: validDeviceUuid } : {}),
        });
      } catch (err) {
        if (validDeviceUuid && err instanceof Error && /device not found/i.test(err.message)) {
          res = await submitTroubleshootQuestion(accessToken, basePayload);
        } else {
          throw err;
        }
      }
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Troubleshooting request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Device Health &amp; AI Diagnostics</h1>
          <p className="page-subtitle">
            Observed local hardware metrics are kept strictly separate from server-side AI
            troubleshooting explanations.
          </p>
        </div>
      </header>

      <section className="card" aria-labelledby="observed-metrics-heading">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 id="observed-metrics-heading" className="card-title">
              Observed Local Device Metrics (Measured Facts)
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Never collects screen frames, keystrokes, clipboard content, paths or passwords.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleCollectSnapshot()}
            disabled={collecting}
          >
            {collecting ? 'Sampling (~200ms)…' : 'Collect Local Health Snapshot'}
          </button>
        </div>

        {snapshot ? (
          <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
            <div className="kv-list" data-testid="observed-health-metrics">
              <div className="kv-row">
                <span className="muted">CPU Utilisation</span>
                <strong>
                  {snapshot.cpuUsagePercent !== null
                    ? `${snapshot.cpuUsagePercent}% (${snapshot.logicalCpuCount ?? '?'} cores)`
                    : 'Unavailable (browser preview / OS inaccessible)'}
                </strong>
              </div>
              <div className="kv-row">
                <span className="muted">Memory Available / Total</span>
                <strong>
                  {snapshot.memoryTotalBytes !== null
                    ? `${formatBytes(snapshot.memoryAvailableBytes)} / ${formatBytes(snapshot.memoryTotalBytes)}`
                    : 'Unavailable'}
                </strong>
              </div>
              <div className="kv-row">
                <span className="muted">System Volume Available / Total</span>
                <strong>
                  {snapshot.systemVolumeTotalBytes !== null
                    ? `${formatBytes(snapshot.systemVolumeAvailableBytes)} / ${formatBytes(snapshot.systemVolumeTotalBytes)}`
                    : 'Unavailable'}
                </strong>
              </div>
              <div className="kv-row">
                <span className="muted">Operating System</span>
                <strong>
                  {snapshot.osName
                    ? `${snapshot.osName} ${snapshot.osVersion ?? ''}`.trim()
                    : 'Unavailable'}
                </strong>
              </div>
            </div>

            <div className="muted" style={{ fontSize: 12 }} data-testid="unavailable-metrics">
              <strong>Not Yet Measurable (no invented values):</strong>{' '}
              {snapshot.unavailableMetrics.join(', ')}
            </div>
          </div>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>
            Click &ldquo;Collect Local Health Snapshot&rdquo; to read live OS metrics.
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="ai-assistant-heading">
        <h2 id="ai-assistant-heading" className="card-title">
          AI Troubleshooting Assistant (Consent &amp; Provider Gated)
        </h2>

        {!aiStatus?.providerConfigured ? (
          <NoticeBanner tone="warn">
            <strong>AI Provider Not Configured:</strong>{' '}
            {aiStatus?.notice ??
              'Backend LLM explanations remain inactive until an operator configures server-side AI credentials. Rule-based diagnostics require sign-in on Account.'}
          </NoticeBanner>
        ) : (
          <NoticeBanner tone="ok">
            <strong>AI Provider Active:</strong> {aiStatus.providerName} ({aiStatus.modelName})
          </NoticeBanner>
        )}

        {error ? (
          <NoticeBanner tone="err">
            <strong>Error:</strong> {error}
          </NoticeBanner>
        ) : null}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          {SUGGESTED_QUESTIONS.map((q) => (
            <button key={q} type="button" className="btn" onClick={() => setQuestion(q)}>
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => void handleTroubleshoot(e)}
          style={{ marginTop: 12, display: 'grid', gap: 10 }}
        >
          <label htmlFor="troubleshoot-question" style={{ fontSize: 13, fontWeight: 600 }}>
            Describe your RemoteX issue
          </label>
          <textarea
            id="troubleshoot-question"
            className="input-text"
            style={{ fontFamily: 'var(--font-sans)', fontSize: 14 }}
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Why is screen sharing not working on macOS?"
            required
          />

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              I authorize RemoteX to inspect my minimal device health metrics for this question
            </span>
          </label>

          <div>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Analyzing…' : 'Analyze Issue'}
            </button>
          </div>
        </form>

        {result ? (
          <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
            <div>
              <strong>Rule-Based Diagnostic Causes (Verified Knowledge Refs)</strong>
              <ul>
                {result.ruleBasedCauses.map((c) => (
                  <li key={`${c.knowledgeRef}-${c.cause}`}>
                    <strong>[{c.confidence.toUpperCase()}]</strong> {c.cause} ({c.knowledgeRef}) —{' '}
                    {c.supportingEvidence}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <strong>AI Narrative Status:</strong> {result.aiStatus}
              {result.aiExplanation ? (
                <p style={{ marginTop: 6 }}>{result.aiExplanation.explanation}</p>
              ) : null}
            </div>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              {result.resolutionPrompt}
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}
