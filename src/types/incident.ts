// src/types/incident.ts
// Shared domain types for scenarios, telemetry, logs, mitigations, and simulation state

export type Severity = 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
export type PlaybackSpeed = 'paused' | '1x' | '2x' | '5x';
export type RoleMode = 'candidate' | 'interviewer';
export type MitigationStatus = 'available' | 'in_progress' | 'success' | 'failed' | 'worsened';
export type RubricLevel = 1 | 2 | 3; // 1=Unsatisfactory, 2=Senior, 3=Staff+
export type ServiceHealth = 'healthy' | 'degraded' | 'critical' | 'unknown';

export interface ServiceDefinition {
  id: string;
  name: string;
  type: 'api' | 'worker' | 'database' | 'cache' | 'queue' | 'gateway';
  namespace: string;
  replicas: number;
  healthyReplicas: number;
  cpuLimit: string;
  memoryLimit: string;
  dependencies: string[];
  healthEndpoint?: string;
}

export interface MetricPoint {
  timestamp: number; // Virtual incident time in seconds (T+0 = 0)
  p50: number;
  p95: number;
  p99: number;
  errorRate: number; // 0-100 percentage
  qps: number;
  cpuPercent: number;
  memoryPercent: number;
  connectionPoolUsed: number;
  connectionPoolMax: number;
  consumerLag?: number;
  cacheHitRate?: number;
}

export interface TelemetrySeries {
  latency: MetricPoint[];
  errors: MetricPoint[];
  saturation: MetricPoint[];
  traffic: MetricPoint[];
}

export interface LogEntry {
  id: string;
  timestamp: number; // Virtual incident time in seconds
  severity: Severity;
  service: string;
  pod: string;
  traceId?: string;
  spanId?: string;
  message: string;
  fields?: Record<string, unknown>;
}

export interface AuditEvent {
  id: string;
  timestamp: number; // Virtual incident time in seconds
  realTimestamp: number; // Real wall-clock time (Date.now())
  type: 'command' | 'mitigation' | 'tab_switch' | 'chart_zoom' | 'rca_note' | 'rubric_score' | 'clock_control';
  actor: 'candidate' | 'interviewer' | 'system';
  payload: {
    command?: string;
    exitCode?: number;
    output?: string;
    mitigationId?: string;
    mitigationStatus?: MitigationStatus;
    tabId?: string;
    chartId?: string;
    timeRange?: string;
    note?: string;
    rubricItem?: string;
    score?: RubricLevel;
    playbackSpeed?: PlaybackSpeed;
    clockPaused?: boolean;
  };
}

export interface MitigationAction {
  id: string;
  name: string;
  description: string;
  category: 'rollback' | 'scale' | 'restart' | 'config' | 'circuit_breaker' | 'manual';
  riskLevel: 'low' | 'medium' | 'high' | 'catastrophic';
  executionLatencySeconds: number; // Simulated deployment/propagation time
  prerequisites?: string[]; // Other mitigation IDs that must complete first
  conflictsWith?: string[]; // Mitigation IDs that cannot run concurrently
  effect: MitigationEffect;
  confirmationRequired: boolean;
  confirmationMessage: string;
  status: MitigationStatus;
  startedAt?: number;
  completedAt?: number;
  resultMessage?: string;
}

export interface MitigationEffect {
  // Delta functions applied to telemetry curves after executionLatencySeconds
  latencyDelta: (t: number, baseValue: number) => number; // t = seconds since mitigation applied
  errorRateDelta: (t: number, baseValue: number) => number;
  saturationDelta: (t: number, baseValue: number) => number;
  trafficDelta: (t: number, baseValue: number) => number;
  connectionPoolDelta: (t: number, baseValue: number) => number;
  // Side effects
  logEntries?: Omit<LogEntry, 'id' | 'timestamp'>[];
  alerts?: string[];
  // Blast radius consequences if applied incorrectly
  blastRadius?: {
    condition: string; // Human-readable condition that triggers blast radius
    latencyMultiplier: number;
    errorRateAddition: number;
    crashProbability: number; // 0-1
    description: string;
  };
}

export interface ScenarioCurve {
  // Mathematical curve parameters for deterministic metric generation
  latency: CurveParams;
  errorRate: CurveParams;
  saturation: CurveParams;
  traffic: CurveParams;
  connectionPool: CurveParams;
  consumerLag?: CurveParams;
  cacheHitRate?: CurveParams;
}

export interface CurveParams {
  baseline: number;
  // Polynomial coefficients: a*t^3 + b*t^2 + c*t + d
  // Or use function for complex curves
  coefficients?: [number, number, number, number];
  customFn?: (t: number) => number;
  jitterAmplitude: number;
  jitterSeed: number;
}

export interface IncidentScenario {
  id: string;
  name: string;
  description: string;
  category: 'database' | 'messaging' | 'cache' | 'network' | 'deployment';
  severity: 'SEV-1' | 'SEV-2' | 'SEV-3';
  estimatedDurationMinutes: number;
  services: ServiceDefinition[];
  initialState: Partial<IncidentState>;
  curves: ScenarioCurve;
  mitigations: MitigationAction[];
  groundTruth: GroundTruth;
  rubricWeights: RubricWeights;
}

export interface GroundTruth {
  rootCause: string;
  contributingFactors: string[];
  timeline: {
    timestamp: number; // Relative to incident start
    event: string;
    evidence: string[];
  }[];
  safeResolutions: string[]; // Mitigation IDs that resolve safely
  destructiveTraps: {
    mitigationId: string;
    consequence: string;
    evidence: string[];
  }[];
  keyIndicators: {
    metric: string;
    threshold: number;
    direction: 'above' | 'below';
    description: string;
  }[];
}

export interface RubricWeights {
  telemetryLiteracy: number; // 0.25
  diagnosticRigor: number; // 0.25
  blastRadiusControl: number; // 0.30
  timeToContainment: number; // 0.20
}

export interface RubricScores {
  telemetryLiteracy: RubricLevel;
  diagnosticRigor: RubricLevel;
  blastRadiusControl: RubricLevel;
  timeToContainment: RubricLevel;
  overall: number; // Weighted average 1-3
  seniorityRating: 'Unsatisfactory' | 'Senior' | 'Staff' | 'Principal';
  mttcSeconds: number | null; // Mean Time To Containment
  containmentAchieved: boolean;
  evidence: {
    telemetryLiteracy: string[];
    diagnosticRigor: string[];
    blastRadiusControl: string[];
    timeToContainment: string[];
  };
}

export interface IncidentState {
  // Core simulation state
  scenarioId: string;
  virtualTime: number; // Seconds since incident inception (T+0)
  realStartTime: number; // Date.now() when scenario started
  playbackSpeed: PlaybackSpeed;
  isPaused: boolean;
  roleMode: RoleMode;
  groundTruthRevealed: boolean;

  // Telemetry
  telemetry: TelemetrySeries;
  currentMetrics: MetricPoint | null;

  // Logs
  logBuffer: LogEntry[];
  logCursor: number; // Index of last displayed log

  // Mitigations
  mitigations: MitigationAction[];
  mitigationHistory: MitigationAction[];

  // Audit
  auditLog: AuditEvent[];

  // RCA
  rcaDraft: RCADraft | null;

  // Rubric (interviewer view)
  rubricScores: RubricScores | null;
  interviewerNotes: string;

  // UI State
  activeTab: WorkspaceTab;
  selectedTimeRange: TimeRange;
  topologySelection: string | null;
}

export interface RCADraft {
  title: string;
  hypothesis: string;
  rootCause: string;
  impact: string;
  actionItems: string;
  lastSavedAt: number;
  version: number;
}

export type WorkspaceTab = 'terminal' | 'logs' | 'mitigations' | 'rca' | 'rubric';

export type TimeRange = '5m' | '15m' | '1h' | 'inception';

export interface TerminalCommand {
  command: string;
  args: string[];
  rawInput: string;
}

export interface TerminalOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface CommandContext {
  cwd: string;
  env: Record<string, string>;
  history: string[];
  historyIndex: number;
}

export interface ParsedKubectlCommand {
  subcommand: 'get' | 'describe' | 'logs' | 'top' | 'exec' | 'rollout' | 'scale';
  resource?: string;
  namespace?: string;
  name?: string;
  flags: Record<string, string | boolean>;
  args: string[];
}

export interface ParsedPsqlCommand {
  query: string;
  flags: Record<string, string | boolean>;
}

export interface ParsedCurlCommand {
  url: string;
  method: string;
  headers: Record<string, string>;
  flags: Record<string, string | boolean>;
  verbose: boolean;
  headOnly: boolean;
}

export interface SimulationConfig {
  tickRateMs: number; // Real ms per simulation tick
  maxLogBufferSize: number;
  maxAuditLogSize: number;
  jitterSeed: number;
  enableDeterministicMode: boolean;
}

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  tickRateMs: 1000, // 1 real second = 1 sim second at 1x
  maxLogBufferSize: 10000,
  maxAuditLogSize: 5000,
  jitterSeed: 42,
  enableDeterministicMode: true,
};

export const SCENARIO_IDS = {
  DB_POOL_EXHAUSTION: 'scenario-db-pool-exhaustion',
  KAFKA_REBALANCE: 'scenario-kafka-rebalance',
  CACHE_STAMPEDE: 'scenario-cache-stampede',
} as const;

export type ScenarioId = typeof SCENARIO_IDS[keyof typeof SCENARIO_IDS];

export const MITIGATION_IDS = {
  ROLLBACK_ANALYTICS: 'mitigation-action-rollback-analytics',
  SCALEUP_CHECKOUT: 'mitigation-action-scaleup-checkout',
  RESTART_DB: 'mitigation-action-restart-db',
  KILL_IDLE_CONNS: 'mitigation-action-kill-idle-conns',
  ENABLE_RATE_LIMITING: 'mitigation-action-enable-rate-limiting',
  ISOLATE_KAFKA_WORKER: 'mitigation-action-isolate-kafka-worker',
  INCREASE_POLL_INTERVAL: 'mitigation-action-increase-poll-interval',
  WARM_CACHE_KEY: 'mitigation-action-warm-cache-key',
  ENABLE_STALE_WHILE_REVALIDATE: 'mitigation-action-enable-stale-revalidate',
  FLUSH_REDIS: 'mitigation-action-flush-redis',
} as const;

export type MitigationId = typeof MITIGATION_IDS[keyof typeof MITIGATION_IDS];

export const RUBRIC_ITEMS = {
  TELEMETRY: 'rubric-score-telemetry',
  HYPOTHESIS: 'rubric-score-hypothesis',
  BLAST_RADIUS: 'rubric-score-blast-radius',
  RCA: 'rubric-score-rca',
} as const;

export type RubricItemId = typeof RUBRIC_ITEMS[keyof typeof RUBRIC_ITEMS];

export interface ExportScorecard {
  scenarioId: string;
  scenarioName: string;
  candidateName?: string;
  interviewerName?: string;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  rubricScores: RubricScores;
  rcaDraft: RCADraft | null;
  auditLog: AuditEvent[];
  mitigationHistory: MitigationAction[];
  finalMetrics: MetricPoint | null;
  exportedAt: number;
  version: string;
}