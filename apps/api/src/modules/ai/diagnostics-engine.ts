export type DomainCondition = 'healthy' | 'warning' | 'critical' | 'unavailable';
export type OverallHealthStatus = 'healthy' | 'degraded' | 'critical' | 'insufficient_data';

export interface DeviceHealthSnapshotInput {
  schemaVersion: number;
  collectedAtUnix: number;
  cpuUsagePercent?: number | null;
  logicalCpuCount?: number | null;
  memoryTotalBytes?: number | null;
  memoryAvailableBytes?: number | null;
  systemVolumeTotalBytes?: number | null;
  systemVolumeAvailableBytes?: number | null;
  osName?: string | null;
  osVersion?: string | null;
  uptimeSeconds?: number | null;
  rttMs?: number | null;
  packetLossPercent?: number | null;
  unavailableMetrics?: string[];
}

export interface DeviceHealthFinding {
  domain: 'cpu' | 'memory' | 'storage' | 'network' | 'service';
  severity: 'warning' | 'critical';
  message: string;
  knowledgeRef: string;
}

export interface DeviceHealthReport {
  overallScore: number | null;
  overallStatus: OverallHealthStatus;
  conditions: {
    cpu: DomainCondition;
    memory: DomainCondition;
    storage: DomainCondition;
    network: DomainCondition;
    service: DomainCondition;
  };
  observedFacts: Record<string, unknown>;
  detectedWarnings: DeviceHealthFinding[];
  recommendedActions: Array<{ knowledgeRef: string; action: string }>;
  unavailableMetrics: string[];
}

const DOMAIN_WEIGHTS: Record<'cpu' | 'memory' | 'storage' | 'network' | 'service', number> = {
  cpu: 25,
  memory: 25,
  storage: 20,
  network: 15,
  service: 15,
};

function scoreForCondition(condition: DomainCondition): number | null {
  switch (condition) {
    case 'healthy':
      return 100;
    case 'warning':
      return 60;
    case 'critical':
      return 20;
    case 'unavailable':
      return null;
  }
}

export function evaluateDeviceHealth(
  snapshot: DeviceHealthSnapshotInput,
  serviceContext: { isRevoked: boolean; presenceState?: string; appVersion: string; os: string },
): DeviceHealthReport {
  const warnings: DeviceHealthFinding[] = [];
  const actions: Array<{ knowledgeRef: string; action: string }> = [];
  const unavailable = new Set<string>(snapshot.unavailableMetrics ?? []);
  const observedFacts: Record<string, unknown> = {
    os: serviceContext.os,
    appVersion: serviceContext.appVersion,
    presenceState: serviceContext.presenceState ?? 'unknown',
    isRevoked: serviceContext.isRevoked,
  };

  // CPU
  let cpuCond: DomainCondition = 'unavailable';
  if (typeof snapshot.cpuUsagePercent === 'number' && Number.isFinite(snapshot.cpuUsagePercent)) {
    observedFacts.cpuUsagePercent = snapshot.cpuUsagePercent;
    if (snapshot.logicalCpuCount) observedFacts.logicalCpuCount = snapshot.logicalCpuCount;
    if (snapshot.cpuUsagePercent > 90) {
      cpuCond = 'critical';
      warnings.push({
        domain: 'cpu',
        severity: 'critical',
        message: `Observed CPU utilisation is ${snapshot.cpuUsagePercent}% (> 90%).`,
        knowledgeRef: 'KB-PERF-CPU-01',
      });
      actions.push({
        knowledgeRef: 'KB-PERF-CPU-01',
        action: 'Close background CPU-heavy workloads before starting remote sessions.',
      });
    } else if (snapshot.cpuUsagePercent >= 75) {
      cpuCond = 'warning';
      warnings.push({
        domain: 'cpu',
        severity: 'warning',
        message: `Observed CPU utilisation is elevated at ${snapshot.cpuUsagePercent}%.`,
        knowledgeRef: 'KB-PERF-CPU-01',
      });
    } else {
      cpuCond = 'healthy';
    }
  } else {
    unavailable.add('cpuUsagePercent');
  }

  // Memory
  let memCond: DomainCondition = 'unavailable';
  if (
    typeof snapshot.memoryTotalBytes === 'number' &&
    snapshot.memoryTotalBytes > 0 &&
    typeof snapshot.memoryAvailableBytes === 'number' &&
    snapshot.memoryAvailableBytes <= snapshot.memoryTotalBytes
  ) {
    const availRatio = snapshot.memoryAvailableBytes / snapshot.memoryTotalBytes;
    const availPct = Math.round(availRatio * 1000) / 10;
    observedFacts.memoryAvailablePercent = availPct;
    observedFacts.memoryTotalGiB = roundGiB(snapshot.memoryTotalBytes);
    observedFacts.memoryAvailableGiB = roundGiB(snapshot.memoryAvailableBytes);
    if (availRatio < 0.08) {
      memCond = 'critical';
      warnings.push({
        domain: 'memory',
        severity: 'critical',
        message: `Available RAM is critically low (${availPct}% / ${observedFacts.memoryAvailableGiB} GiB).`,
        knowledgeRef: 'KB-PERF-MEM-01',
      });
      actions.push({
        knowledgeRef: 'KB-PERF-MEM-01',
        action: 'Free system memory by closing unused applications.',
      });
    } else if (availRatio < 0.15) {
      memCond = 'warning';
      warnings.push({
        domain: 'memory',
        severity: 'warning',
        message: `Available RAM is low (${availPct}% remaining).`,
        knowledgeRef: 'KB-PERF-MEM-01',
      });
    } else {
      memCond = 'healthy';
    }
  } else {
    unavailable.add('memory');
  }

  // Storage
  let storageCond: DomainCondition = 'unavailable';
  if (
    typeof snapshot.systemVolumeTotalBytes === 'number' &&
    snapshot.systemVolumeTotalBytes > 0 &&
    typeof snapshot.systemVolumeAvailableBytes === 'number' &&
    snapshot.systemVolumeAvailableBytes <= snapshot.systemVolumeTotalBytes
  ) {
    const availRatio = snapshot.systemVolumeAvailableBytes / snapshot.systemVolumeTotalBytes;
    const availGiB = roundGiB(snapshot.systemVolumeAvailableBytes);
    observedFacts.systemVolumeAvailableGiB = availGiB;
    observedFacts.systemVolumeTotalGiB = roundGiB(snapshot.systemVolumeTotalBytes);
    if (availRatio < 0.05 || availGiB < 2) {
      storageCond = 'critical';
      warnings.push({
        domain: 'storage',
        severity: 'critical',
        message: `System volume free space is critically low (${availGiB} GiB remaining).`,
        knowledgeRef: 'KB-STOR-DISK-01',
      });
      actions.push({
        knowledgeRef: 'KB-STOR-DISK-01',
        action: 'Reclaim space on the system volume (>= 5 GiB recommended for updates and logs).',
      });
    } else if (availRatio < 0.15 || availGiB < 5) {
      storageCond = 'warning';
      warnings.push({
        domain: 'storage',
        severity: 'warning',
        message: `System volume free space is low (${availGiB} GiB remaining).`,
        knowledgeRef: 'KB-STOR-DISK-01',
      });
    } else {
      storageCond = 'healthy';
    }
  } else {
    unavailable.add('systemVolume');
  }

  // Network (never invented if absent)
  let networkCond: DomainCondition = 'unavailable';
  if (typeof snapshot.rttMs === 'number' || typeof snapshot.packetLossPercent === 'number') {
    const rtt = snapshot.rttMs ?? null;
    const loss = snapshot.packetLossPercent ?? null;
    if (rtt !== null) observedFacts.rttMs = rtt;
    if (loss !== null) observedFacts.packetLossPercent = loss;
    if ((rtt !== null && rtt > 200) || (loss !== null && loss > 3)) {
      networkCond = 'critical';
      warnings.push({
        domain: 'network',
        severity: 'critical',
        message: `Degraded network telemetry measured (RTT: ${rtt ?? 'n/a'} ms, loss: ${loss ?? 'n/a'}%).`,
        knowledgeRef: 'KB-NET-SLOW-RELAY',
      });
    } else if ((rtt !== null && rtt > 100) || (loss !== null && loss > 1)) {
      networkCond = 'warning';
      warnings.push({
        domain: 'network',
        severity: 'warning',
        message: `Elevated network latency/loss measured (RTT: ${rtt ?? 'n/a'} ms, loss: ${loss ?? 'n/a'}%).`,
        knowledgeRef: 'KB-NET-SLOW-RELAY',
      });
    } else {
      networkCond = 'healthy';
    }
  } else {
    unavailable.add('networkRttMs');
    unavailable.add('networkPacketLossPercent');
  }

  // Service condition
  let serviceCond: DomainCondition = 'unavailable';
  if (serviceContext.isRevoked) {
    serviceCond = 'critical';
    warnings.push({
      domain: 'service',
      severity: 'critical',
      message: 'Device identity is revoked and cannot authenticate sessions.',
      knowledgeRef: 'KB-DEV-OFFLINE-REVOKED',
    });
    actions.push({
      knowledgeRef: 'KB-DEV-OFFLINE-REVOKED',
      action: 'Re-register a new Ed25519 identity for this device from an authorized account.',
    });
  } else if (serviceContext.presenceState === 'online' || serviceContext.presenceState === 'busy') {
    serviceCond = 'healthy';
  } else if (serviceContext.presenceState === 'offline') {
    serviceCond = 'warning';
    warnings.push({
      domain: 'service',
      severity: 'warning',
      message: 'Device control-plane presence is currently offline.',
      knowledgeRef: 'KB-DEV-OFFLINE-REVOKED',
    });
  }

  const conditions = {
    cpu: cpuCond,
    memory: memCond,
    storage: storageCond,
    network: networkCond,
    service: serviceCond,
  };

  let weightedSum = 0;
  let weightTotal = 0;
  let measuredCount = 0;
  for (const [k, cond] of Object.entries(conditions) as Array<
    [keyof typeof conditions, DomainCondition]
  >) {
    const score = scoreForCondition(cond);
    if (score !== null) {
      measuredCount += 1;
      weightedSum += score * DOMAIN_WEIGHTS[k];
      weightTotal += DOMAIN_WEIGHTS[k];
    }
  }

  let overallScore: number | null = null;
  let overallStatus: OverallHealthStatus = 'insufficient_data';
  if (measuredCount >= 2 && weightTotal > 0) {
    overallScore = Math.round(weightedSum / weightTotal);
    const vals = Object.values(conditions);
    if (vals.includes('critical')) overallStatus = 'critical';
    else if (vals.includes('warning')) overallStatus = 'degraded';
    else overallStatus = 'healthy';
  }

  return {
    overallScore,
    overallStatus,
    conditions,
    observedFacts,
    detectedWarnings: warnings,
    recommendedActions: actions,
    unavailableMetrics: [...unavailable].sort(),
  };
}

export interface ConnectionTelemetryInput {
  iceState?: 'new' | 'checking' | 'connected' | 'completed' | 'failed' | 'disconnected' | 'closed';
  candidateType?: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  stunReachable?: boolean;
  turnActive?: boolean;
  rttMs?: number;
  packetLossPercent?: number;
  jitterMs?: number;
  bitrateKbps?: number;
  fps?: number;
  encodeLatencyMs?: number;
  decodeLatencyMs?: number;
  reconnectCount?: number;
}

export interface ConnectionPatternFinding {
  pattern: string;
  confidence: 'high' | 'medium' | 'low';
  supportingMetrics: Record<string, unknown>;
  knowledgeRef: string;
}

export interface ConnectionDiagnosticsReport {
  connectionHealth: 'healthy' | 'degraded' | 'critical' | 'insufficient_telemetry';
  detectedPatterns: ConnectionPatternFinding[];
  supportingMetrics: Record<string, unknown>;
  recommendedSteps: string[];
  telemetrySourceNote: string;
}

export function evaluateConnectionDiagnostics(
  t: ConnectionTelemetryInput,
): ConnectionDiagnosticsReport {
  const supportingMetrics: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) {
    if (v !== undefined && v !== null) supportingMetrics[k] = v;
  }

  const telemetrySourceNote =
    'Desktop WebRTC media/transport integration is currently gated on Phase 2; only metrics explicitly supplied in this request were evaluated.';

  if (Object.keys(supportingMetrics).length === 0) {
    return {
      connectionHealth: 'insufficient_telemetry',
      detectedPatterns: [],
      supportingMetrics: {},
      recommendedSteps: [
        'Supply measured WebRTC ICE/RTT/packet-loss/codec telemetry before diagnosing connection behaviour.',
      ],
      telemetrySourceNote,
    };
  }

  const patterns: ConnectionPatternFinding[] = [];
  const steps: string[] = [];

  if (t.iceState === 'failed') {
    patterns.push({
      pattern: 'repeated_ice_failures',
      confidence: 'high',
      supportingMetrics: { iceState: t.iceState, stunReachable: t.stunReachable ?? null },
      knowledgeRef: 'KB-NET-ICE-FAIL',
    });
    steps.push('Verify outbound UDP/TCP 443 reachability to configured STUN/TURN relays.');
  }

  if (t.turnActive === true || t.candidateType === 'relay') {
    patterns.push({
      pattern: 'direct_p2p_failed_turn_relay_active',
      confidence: 'high',
      supportingMetrics: {
        candidateType: t.candidateType ?? null,
        turnActive: Boolean(t.turnActive),
      },
      knowledgeRef: 'KB-NET-SLOW-RELAY',
    });
    steps.push(
      'Direct P2P did not complete; traffic is traversing TURN relay, which adds hop latency.',
    );
  }

  if (typeof t.rttMs === 'number' && t.rttMs > 150) {
    patterns.push({
      pattern: 'high_network_latency',
      confidence: t.rttMs > 250 ? 'high' : 'medium',
      supportingMetrics: { rttMs: t.rttMs, jitterMs: t.jitterMs ?? null },
      knowledgeRef: 'KB-NET-SLOW-RELAY',
    });
    steps.push(
      `High round-trip time measured (${t.rttMs} ms); check Wi-Fi signal or switch to wired Ethernet.`,
    );
  }

  if (typeof t.packetLossPercent === 'number' && t.packetLossPercent > 1.5) {
    patterns.push({
      pattern: 'elevated_packet_loss',
      confidence: t.packetLossPercent > 4 ? 'high' : 'medium',
      supportingMetrics: { packetLossPercent: t.packetLossPercent },
      knowledgeRef: 'KB-NET-SLOW-RELAY',
    });
    steps.push(
      `Packet loss measured at ${t.packetLossPercent}%; reduce competing uploads/downloads.`,
    );
  }

  if (typeof t.reconnectCount === 'number' && t.reconnectCount >= 2) {
    patterns.push({
      pattern: 'unstable_network_reconnects',
      confidence: 'medium',
      supportingMetrics: { reconnectCount: t.reconnectCount },
      knowledgeRef: 'KB-NET-RECONNECT',
    });
    steps.push(
      'Multiple reconnects observed; inspect local interface switches (Wi-Fi/VPN transitions).',
    );
  }

  if (typeof t.encodeLatencyMs === 'number' && t.encodeLatencyMs > 25) {
    patterns.push({
      pattern: 'encoder_bottleneck',
      confidence: 'high',
      supportingMetrics: { encodeLatencyMs: t.encodeLatencyMs, fps: t.fps ?? null },
      knowledgeRef: 'KB-PERF-CPU-01',
    });
    steps.push('Host video encode latency exceeds 25 ms; close heavy host GPU/CPU tasks.');
  }

  if (typeof t.decodeLatencyMs === 'number' && t.decodeLatencyMs > 15) {
    patterns.push({
      pattern: 'decoder_bottleneck',
      confidence: 'high',
      supportingMetrics: { decodeLatencyMs: t.decodeLatencyMs },
      knowledgeRef: 'KB-PERF-CPU-01',
    });
    steps.push(
      'Viewer decode latency exceeds 15 ms; check viewer hardware acceleration availability.',
    );
  }

  let connectionHealth: ConnectionDiagnosticsReport['connectionHealth'] = 'healthy';
  if (
    t.iceState === 'failed' ||
    (typeof t.packetLossPercent === 'number' && t.packetLossPercent > 5) ||
    (typeof t.rttMs === 'number' && t.rttMs > 300)
  ) {
    connectionHealth = 'critical';
  } else if (patterns.length > 0) {
    connectionHealth = 'degraded';
  }

  return {
    connectionHealth,
    detectedPatterns: patterns,
    supportingMetrics,
    recommendedSteps:
      steps.length > 0
        ? steps
        : ['Supplied network and media telemetry fall within healthy thresholds.'],
    telemetrySourceNote,
  };
}

export interface TroubleshootingMatch {
  cause: string;
  confidence: 'high' | 'medium' | 'low';
  supportingEvidence: string;
  knowledgeRef: string;
  steps: string[];
  expectedOutcome: string;
}

export function evaluateTroubleshootingIssue(params: {
  redactedQuestion: string;
  os?: string;
  deviceStatus?: { isRevoked: boolean; presenceState: string };
  health?: DeviceHealthReport | null;
  telemetry?: ConnectionDiagnosticsReport | null;
}): {
  observedEvidence: Record<string, unknown>;
  rankedCauses: TroubleshootingMatch[];
  resolutionPrompt: string;
} {
  const q = params.redactedQuestion.toLowerCase();
  const observedEvidence: Record<string, unknown> = {};
  if (params.os) observedEvidence.os = params.os;
  if (params.deviceStatus) observedEvidence.deviceStatus = params.deviceStatus;
  if (params.health) observedEvidence.health = params.health;
  if (params.telemetry) observedEvidence.telemetry = params.telemetry;

  const causes: TroubleshootingMatch[] = [];

  if (params.deviceStatus?.isRevoked) {
    causes.push({
      cause: 'Device identity has been revoked',
      confidence: 'high',
      supportingEvidence: 'Device record reports isRevoked = true.',
      knowledgeRef: 'KB-DEV-OFFLINE-REVOKED',
      steps: ['Re-register a fresh Ed25519 identity from an authorized account.'],
      expectedOutcome: 'New device UUID and 9-digit Device ID can authenticate again.',
    });
  } else if (params.deviceStatus?.presenceState === 'offline' || /offline|unreachable/.test(q)) {
    causes.push({
      cause: 'Device control-plane presence is offline or not running',
      confidence: params.deviceStatus?.presenceState === 'offline' ? 'high' : 'medium',
      supportingEvidence:
        params.deviceStatus?.presenceState === 'offline'
          ? 'Redis presence state is offline.'
          : 'User reported device offline; verify RemoteX app is open and network connected.',
      knowledgeRef: 'KB-DEV-OFFLINE-REVOKED',
      steps: [
        'Confirm RemoteX desktop app is open and signed into Supabase Auth.',
        'Check internet connectivity and ensure signaling endpoint is reachable.',
      ],
      expectedOutcome: 'Heartbeat updates presence to online.',
    });
  }

  if (
    /screen|share|capture|permission|black screen|accessibility|microphone|clipboard|file|input/.test(
      q,
    )
  ) {
    if (params.os === 'macos' || /mac|tcc|screen recording|accessibility/.test(q)) {
      causes.push({
        cause:
          'macOS TCC Screen Recording / Accessibility consent or Phase 2 native engine pending',
        confidence: 'high',
        supportingEvidence:
          'macOS ScreenCaptureKit & CGEvent injection require user consent in System Settings and Phase 2 desktop integration.',
        knowledgeRef: 'KB-PLAT-MACOS-TCC',
        steps: [
          'Open System Settings → Privacy & Security → Screen Recording and Accessibility to verify consent.',
          'Note: live desktop capture, clipboard sync, audio, and file transfer remain unimplemented in the current Phase 2/6 foundation build.',
        ],
        expectedOutcome: 'Correct OS permissions ready; media streaming awaits Phase 2 completion.',
      });
    } else if (params.os === 'linux' || /wayland|x11|pipewire|portal/.test(q)) {
      causes.push({
        cause: 'Linux XDG Desktop Portal / PipeWire session or Wayland/X11 capability gap',
        confidence: 'high',
        supportingEvidence:
          'Linux capture requires PipeWire/XDG Portal consent on Wayland and x11rb on X11; production capture/input crates are pending Phase 2.',
        knowledgeRef: 'KB-PLAT-LINUX-WAYLAND',
        steps: [
          'Verify xdg-desktop-portal and PipeWire services are active on Wayland sessions.',
          'Note: live desktop capture, remote input, clipboard, and file transfer are still not implemented in this build.',
        ],
        expectedOutcome: 'Portal readiness verified.',
      });
    } else {
      causes.push({
        cause: 'Native media/clipboard/file subsystem not yet enabled in desktop engine',
        confidence: 'high',
        supportingEvidence:
          'Current desktop build marks screen_capture, remote_input, and clipboard as not_implemented (Phase 2 gate).',
        knowledgeRef: 'KB-PHASE2-MEDIA-PENDING',
        steps: [
          'Check Dashboard capability status card to confirm native feature availability on this build.',
        ],
        expectedOutcome: 'Confirms whether limitation is OS permission vs build stage.',
      });
    }
  }

  if (
    /slow|lag|latency|disconnect|freeze|jitter|turn/.test(q) ||
    (params.telemetry?.detectedPatterns.length ?? 0) > 0
  ) {
    causes.push({
      cause: 'Network latency, packet loss, or TURN relay traversal',
      confidence: (params.telemetry?.detectedPatterns.length ?? 0) > 0 ? 'high' : 'medium',
      supportingEvidence:
        params.telemetry && params.telemetry.detectedPatterns.length > 0
          ? `Detected patterns: ${params.telemetry.detectedPatterns.map((p) => p.pattern).join(', ')}.`
          : 'No live WebRTC telemetry attached; latency/packet-loss symptoms commonly map to Wi-Fi loss or TURN relay hops.',
      knowledgeRef: 'KB-NET-SLOW-RELAY',
      steps: [
        'Run connection diagnostics with real RTT/packet-loss telemetry when available.',
        'Switch to wired Ethernet or verify UDP 3478/443 reachability to reduce relay fallback.',
      ],
      expectedOutcome: 'Lower round-trip time and fewer frame drops.',
    });
  }

  if ((params.health?.detectedWarnings.length ?? 0) > 0) {
    causes.push({
      cause: 'Host CPU, memory, or disk pressure detected in local snapshot',
      confidence: 'high',
      supportingEvidence: params.health!.detectedWarnings.map((w) => w.message).join(' '),
      knowledgeRef: params.health!.detectedWarnings[0]!.knowledgeRef,
      steps: params.health!.recommendedActions.map((a) => a.action),
      expectedOutcome: 'Reduced system contention and improved stability.',
    });
  }

  if (causes.length === 0) {
    causes.push({
      cause: 'Insufficient diagnostic evidence to pinpoint a specific fault',
      confidence: 'low',
      supportingEvidence: 'No device health warnings or WebRTC telemetry anomalies were present.',
      knowledgeRef: 'KB-GENERAL-EVIDENCE',
      steps: [
        'Collect a local health snapshot from the desktop app before retrying diagnostics.',
        'Escalate to a human support engineer with the device UUID if the issue persists.',
      ],
      expectedOutcome: 'Provides measurable metrics for accurate diagnosis.',
    });
  }

  return {
    observedEvidence,
    rankedCauses: causes,
    resolutionPrompt:
      'Please verify whether these steps resolved the issue. RemoteX never marks an issue resolved without verification.',
  };
}

function roundGiB(bytes: number): number {
  return Math.round((bytes / 1024 ** 3) * 100) / 100;
}
