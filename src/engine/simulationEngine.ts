import {
  Scenario,
  ScenarioId,
  Service,
  ServiceId,
  MetricSeries,
  MetricPoint,
  LogEntry,
  LogSeverity,
  MitigationAction,
  MitigationId,
  MitigationStatus,
  SimulationState,
  SimulationSpeed,
  AuditEvent,
  AuditEventType,
  GroundTruth,
  TelemetrySnapshot,
  ConnectionPoolState,
} from '../types/incident';

import {
  ScenarioCatalog,
  SCENARIO_CATALOG,
  getScenarioById,
} from '../data/scenarioCatalog';

import {
  generateLogStream,
  getMockPods,
  getMockTopOutput,
  getMockPsqlOutput,
  getMockCurlOutput,
} from '../data/mockData';

import { v4 as uuidv4 } from 'uuid';

// ============================================================================
// Constants & Configuration
// ============================================================================

const TICK_INTERVAL_MS = 1000; // 1 real second per tick at 1x speed
const MAX_LOG_BUFFER_SIZE = 5000;
const MAX_AUDIT_BUFFER_SIZE = 2000;
const JITTER_SEED = 0xC0FFEE; // Deterministic seed for jitter

// Deterministic pseudo-random number generator (Mulberry32)
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return function () {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// Telemetry Curve Generators (Deterministic Mathematical Functions)
// ============================================================================

interface CurveParams {
  baseline: number;
  amplitude: number;
  frequency: number;
  phase: number;
  decay?: number;
  growth?: number;
}

function evaluateCurve(t: number, params: CurveParams, random: () => number): number {
  const { baseline, amplitude, frequency, phase, decay = 0, growth = 0 } = params;
  const oscillation = Math.sin(2 * Math.PI * frequency * t + phase) * amplitude;
  const trend = growth * t - decay * t * t;
  const jitter = (random() - 0.5) * amplitude * 0.1; // 10% jitter
  return Math.max(0, baseline + oscillation + trend + jitter);
}

// Scenario-specific telemetry curve definitions
const TELEMETRY_CURVES: Record<ScenarioId, {
  latencyP50: CurveParams;
  latencyP95: CurveParams;
  latencyP99: CurveParams;
  errorRate5xx: CurveParams;
  errorRate4xx: CurveParams;
  dbConnectionPool: CurveParams;
  dbCpu: CurveParams;
  dbMemory: CurveParams;
  checkoutCpu: CurveParams;
  checkoutMemory: CurveParams;
  analyticsCpu: CurveParams;
  kafkaLag: CurveParams;
  redisCpu: CurveParams;
  redisMemory: CurveParams;
  qps: CurveParams;
}> = {
  'scenario-db-pool-exhaustion': {
    latencyP50: { baseline: 45, amplitude: 120, frequency: 0.001, phase: 0, growth: 0.8 },
    latencyP95: { baseline: 180, amplitude: 400, frequency: 0.001, phase: 0.5, growth: 1.5 },
    latencyP99: { baseline: 850, amplitude: 2500, frequency: 0.001, phase: 1.0, growth: 8.5 },
    errorRate5xx: { baseline: 0.5, amplitude: 2, frequency: 0.001, phase: 0, growth: 0.15 },
    errorRate4xx: { baseline: 1.2, amplitude: 0.8, frequency: 0.001, phase: 0, growth: 0.02 },
    dbConnectionPool: { baseline: 45, amplitude: 15, frequency: 0.0005, phase: 0, growth: 2.2 },
    dbCpu: { baseline: 15, amplitude: 5, frequency: 0.001, phase: 0, growth: 0.01 },
    dbMemory: { baseline: 62, amplitude: 3, frequency: 0.0005, phase: 0, growth: 0.005 },
    checkoutCpu: { baseline: 380, amplitude: 80, frequency: 0.001, phase: 0, growth: 5 },
    checkoutMemory: { baseline: 290, amplitude: 20, frequency: 0.0005, phase: 0, growth: 1 },
    analyticsCpu: { baseline: 42, amplitude: 8, frequency: 0.001, phase: 0, growth: 0.2 },
    kafkaLag: { baseline: 120, amplitude: 50, frequency: 0.001, phase: 0, growth: 0 },
    redisCpu: { baseline: 25, amplitude: 5, frequency: 0.001, phase: 0, growth: 0 },
    redisMemory: { baseline: 45, amplitude: 3, frequency: 0.0005, phase: 0, growth: 0 },
    qps: { baseline: 1200, amplitude: 100, frequency: 0.001, phase: 0, decay: 0.02 },
  },
  'scenario-kafka-rebalance': {
    latencyP50: { baseline: 55, amplitude: 200, frequency: 0.002, phase: 0, growth: 1.2 },
    latencyP95: { baseline: 220, amplitude: 800, frequency: 0.002, phase: 0.5, growth: 4 },
    latencyP99: { baseline: 1200, amplitude: 5000, frequency: 0.002, phase: 1.0, growth: 25 },
    errorRate5xx: { baseline: 0.8, amplitude: 5, frequency: 0.002, phase: 0, growth: 0.3 },
    errorRate4xx: { baseline: 1.5, amplitude: 1, frequency: 0.002, phase: 0, growth: 0.05 },
    dbConnectionPool: { baseline: 55, amplitude: 10, frequency: 0.001, phase: 0, growth: 0.5 },
    dbCpu: { baseline: 25, amplitude: 10, frequency: 0.001, phase: 0, growth: 0.1 },
    dbMemory: { baseline: 58, amplitude: 4, frequency: 0.0005, phase: 0, growth: 0.01 },
    checkoutCpu: { baseline: 420, amplitude: 120, frequency: 0.002, phase: 0, growth: 8 },
    checkoutMemory: { baseline: 310, amplitude: 30, frequency: 0.001, phase: 0, growth: 2 },
    analyticsCpu: { baseline: 38, amplitude: 6, frequency: 0.001, phase: 0, growth: 0.1 },
    kafkaLag: { baseline: 5000, amplitude: 50000, frequency: 0.0005, phase: 0, growth: 200 },
    redisCpu: { baseline: 30, amplitude: 8, frequency: 0.001, phase: 0, growth: 0 },
    redisMemory: { baseline: 50, amplitude: 5, frequency: 0.0005, phase: 0, growth: 0 },
    qps: { baseline: 800, amplitude: 200, frequency: 0.002, phase: 0, decay: 0.05 },
  },
  'scenario-cache-stampede': {
    latencyP50: { baseline: 65, amplitude: 300, frequency: 0.0015, phase: 0, growth: 2 },
    latencyP95: { baseline: 350, amplitude: 1200, frequency: 0.0015, phase: 0.5, growth: 8 },
    latencyP99: { baseline: 1800, amplitude: 6000, frequency: 0.0015, phase: 1.0, growth: 40 },
    errorRate5xx: { baseline: 1.0, amplitude: 8, frequency: 0.0015, phase: 0, growth: 0.4 },
    errorRate4xx: { baseline: 2.0, amplitude: 1.5, frequency: 0.0015, phase: 0, growth: 0.08 },
    dbConnectionPool: { baseline: 60, amplitude: 20, frequency: 0.001, phase: 0, growth: 1.5 },
    dbCpu: { baseline: 85, amplitude: 15, frequency: 0.001, phase: 0, growth: 0.5 },
    dbMemory: { baseline: 72, amplitude: 8, frequency: 0.0005, phase: 0, growth: 0.02 },
    checkoutCpu: { baseline: 520, amplitude: 150, frequency: 0.0015, phase: 0, growth: 12 },
    checkoutMemory: { baseline: 380, amplitude: 50, frequency: 0.001, phase: 0, growth: 3 },
    analyticsCpu: { baseline: 45, amplitude: 10, frequency: 0.001, phase: 0, growth: 0.2 },
    kafkaLag: { baseline: 200, amplitude: 100, frequency: 0.001, phase: 0, growth: 0 },
    redisCpu: { baseline: 95, amplitude: 5, frequency: 0.001, phase: 0, growth: 0.1 },
    redisMemory: { baseline: 88, amplitude: 4, frequency: 0.0005, phase: 0, growth: 0.01 },
    qps: { baseline: 1500, amplitude: 300, frequency: 0.0015, phase: 0, decay: 0.03 },
  },
};

// Mitigation effect curves (deltas applied after mitigation execution)
interface MitigationDelta {
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  errorRate5xx: number;
  errorRate4xx: number;
  dbConnectionPool: number;
  dbCpu: number;
  dbMemory: number;
  checkoutCpu: number;
  checkoutMemory: number;
  analyticsCpu: number;
  kafkaLag: number;
  redisCpu: number;
  redisMemory: number;
  qps: number;
  // Time-based decay/growth functions
  latencyP50Fn?: (t: number) => number;
  latencyP99Fn?: (t: number) => number;
  errorRate5xxFn?: (t: number) => number;
  dbConnectionPoolFn?: (t: number) => number;
}

const MITIGATION_DELTAS: Record<MitigationId, MitigationDelta> = {
  'rollback-analytics': {
    latencyP50: -80,
    latencyP95: -300,
    latencyP99: -6000,
    errorRate5xx: -30,
    errorRate4xx: -2,
    dbConnectionPool: -120,
    dbCpu: -5,
    dbMemory: -2,
    checkoutCpu: -200,
    checkoutMemory: -50,
    analyticsCpu: -10,
    kafkaLag: 0,
    redisCpu: 0,
    redisMemory: 0,
    qps: 200,
    latencyP99Fn: (t) => -6000 * Math.exp(-t / 45), // Recovers over ~45s
    errorRate5xxFn: (t) => -30 * Math.exp(-t / 30),
    dbConnectionPoolFn: (t) => -120 * Math.exp(-t / 20),
  },
  'scaleup-checkout': {
    latencyP50: 120,
    latencyP95: 500,
    latencyP99: 8000,
    errorRate5xx: 25,
    errorRate4xx: 5,
    dbConnectionPool: 180,
    dbCpu: 45,
    dbMemory: 15,
    checkoutCpu: 800,
    checkoutMemory: 400,
    analyticsCpu: 0,
    kafkaLag: 0,
    redisCpu: 0,
    redisMemory: 0,
    qps: -300,
    latencyP99Fn: (t) => 8000 * (1 - Math.exp(-t / 60)) * Math.exp(-t / 300), // Spikes then crashes
    errorRate5xxFn: (t) => 25 * (1 - Math.exp(-t / 45)) * Math.exp(-t / 200),
    dbConnectionPoolFn: (t) => 180 * (1 - Math.exp(-t / 30)),
  },
  'restart-db': {
    latencyP50: 5000,
    latencyP95: 15000,
    latencyP99: 30000,
    errorRate5xx: 95,
    errorRate4xx: 10,
    dbConnectionPool: -200, // All connections dropped
    dbCpu: 100,
    dbMemory: -30,
    checkoutCpu: 200,
    checkoutMemory: 100,
    analyticsCpu: 0,
    kafkaLag: 50000,
    redisCpu: 0,
    redisMemory: 0,
    qps: -1000,
    latencyP99Fn: (t) => t < 120 ? 30000 : 30000 * Math.exp(-(t - 120) / 180), // 2min downtime
    errorRate5xxFn: (t) => t < 120 ? 95 : 95 * Math.exp(-(t - 120) / 120),
    dbConnectionPoolFn: (t) => t < 120 ? -200 : -200 * Math.exp(-(t - 120) / 60),
  },
  'kill-idle-connections': {
    latencyP50: -40,
    latencyP95: -150,
    latencyP99: -3000,
    errorRate5xx: -15,
    errorRate4xx: -1,
    dbConnectionPool: -80,
    dbCpu: -3,
    dbMemory: -1,
    checkoutCpu: -80,
    checkoutMemory: -20,
    analyticsCpu: 0,
    kafkaLag: 0,
    redisCpu: 0,
    redisMemory: 0,
    qps: 100,
    latencyP99Fn: (t) => -3000 * Math.exp(-t / 30),
    errorRate5xxFn: (t) => -15 * Math.exp(-t / 20),
    dbConnectionPoolFn: (t) => -80 * Math.exp(-t / 15),
  },
  'enable-rate-limiting': {
    latencyP50: -20,
    latencyP95: -80,
    latencyP99: -1500,
    errorRate5xx: -10,
    errorRate4xx: 15, // More 429s
    dbConnectionPool: -40,
    dbCpu: -8,
    dbMemory: -3,
    checkoutCpu: -100,
    checkoutMemory: -30,
    analyticsCpu: 0,
    kafkaLag: 0,
    redisCpu: 0,
    redisMemory: 0,
    qps: -400,
    latencyP99Fn: (t) => -1500 * (1 - Math.exp(-t / 20)),
    errorRate5xxFn: (t) => -10 * (1 - Math.exp(-t / 15)),
    dbConnectionPoolFn: (t) => -40 * (1 - Math.exp(-t / 10)),
  },
};

// ============================================================================
// State Creation
// ============================================================================

export function createInitialState(scenarioId: ScenarioId = 'scenario-db-pool-exhaustion'): SimulationState {
  const scenario = getScenarioById(scenarioId);
  if (!scenario) {
    throw new Error(`Scenario not found: ${scenarioId}`);
  }

  const random = createSeededRandom(JITTER_SEED);
  const now = Date.now();
  const startTime = now - 200 * 1000; // Start at T+03:20 (200 seconds into incident)

  // Generate initial telemetry snapshot
  const initialTelemetry = generateTelemetrySnapshot(scenario, 200, [], random);

  // Generate initial log stream
  const initialLogs = generateLogStream(scenario, 0, 200, random);

  // Initialize services with health status
  const services: Record<ServiceId, Service> = {};
  scenario.services.forEach((svc, idx) => {
    services[svc.id] = {
      ...svc,
      health: calculateServiceHealth(svc.id, initialTelemetry, scenario),
      lastUpdated: now,
    };
  });

  // Initialize connection pool state
  const connectionPool: ConnectionPoolState = {
    total: 200,
    active: Math.floor(initialTelemetry.dbConnectionPool),
    idle: Math.max(0, 200 - Math.floor(initialTelemetry.dbConnectionPool)),
    idleInTransaction: Math.floor(initialTelemetry.dbConnectionPool * 0.95),
    waiting: Math.floor(initialTelemetry.dbConnectionPool * 0.1),
    maxWaitTimeMs: initialTelemetry.latencyP99 > 5000 ? initialTelemetry.latencyP99 : 0,
  };

  return {
    scenarioId,
    scenario,
    virtualTimeSeconds: 200, // T+03:20
    realTimeStartMs: startTime,
    speed: '1x',
    isPaused: false,
    telemetry: initialTelemetry,
    telemetryHistory: [initialTelemetry],
    logs: initialLogs,
    services,
    connectionPool,
    activeMitigations: [],
    mitigationHistory: [],
    auditJournal: [],
    groundTruthRevealed: false,
    candidateView: true,
    rcaDraft: {
      title: '',
      hypothesis: '',
      rootCause: '',
      impact: '',
      actionItems: '',
      lastSaved: null,
    },
    rubricScores: {
      telemetryLiteracy: null,
      hypothesisRigor: null,
      blastRadiusControl: null,
      rcaRemediation: null,
      overall: null,
      mttcSeconds: null,
    },
    interviewerNotes: '',
  };
}

// ============================================================================
// Telemetry Generation
// ============================================================================

function generateTelemetrySnapshot(
  scenario: Scenario,
  virtualTimeSeconds: number,
  activeMitigations: Array<{ id: MitigationId; appliedAt: number }>,
  random: () => number
): TelemetrySnapshot {
  const curves = TELEMETRY_CURVES[scenario.id];
  const t = virtualTimeSeconds;

  // Base metrics from curves
  let latencyP50 = evaluateCurve(t, curves.latencyP50, random);
  let latencyP95 = evaluateCurve(t, curves.latencyP95, random);
  let latencyP99 = evaluateCurve(t, curves.latencyP99, random);
  let errorRate5xx = evaluateCurve(t, curves.errorRate5xx, random);
  let errorRate4xx = evaluateCurve(t, curves.errorRate4xx, random);
  let dbConnectionPool = evaluateCurve(t, curves.dbConnectionPool, random);
  let dbCpu = evaluateCurve(t, curves.dbCpu, random);
  let dbMemory = evaluateCurve(t, curves.dbMemory, random);
  let checkoutCpu = evaluateCurve(t, curves.checkoutCpu, random);
  let checkoutMemory = evaluateCurve(t, curves.checkoutMemory, random);
  let analyticsCpu = evaluateCurve(t, curves.analyticsCpu, random);
  let kafkaLag = evaluateCurve(t, curves.kafkaLag, random);
  let redisCpu = evaluateCurve(t, curves.redisCpu, random);
  let redisMemory = evaluateCurve(t, curves.redisMemory, random);
  let qps = evaluateCurve(t, curves.qps, random);

  // Apply mitigation deltas
  activeMitigations.forEach(({ id, appliedAt }) => {
    const delta = MITIGATION_DELTAS[id];
    const elapsed = t - appliedAt;
    if (elapsed < 0) return; // Not yet effective

    // Immediate delta
    latencyP50 += delta.latencyP50;
    latencyP95 += delta.latencyP95;
    latencyP99 += delta.latencyP99;
    errorRate5xx += delta.errorRate5xx;
    errorRate4xx += delta.errorRate4xx;
    dbConnectionPool += delta.dbConnectionPool;
    dbCpu += delta.dbCpu;
    dbMemory += delta.dbMemory;
    checkoutCpu += delta.checkoutCpu;
    checkoutMemory += delta.checkoutMemory;
    analyticsCpu += delta.analyticsCpu;
    kafkaLag += delta.kafkaLag;
    redisCpu += delta.redisCpu;
    redisMemory += delta.redisMemory;
    qps += delta.qps;

    // Time-based function deltas
    if (delta.latencyP99Fn) latencyP99 += delta.latencyP99Fn(elapsed);
    if (delta.errorRate5xxFn) errorRate5xx += delta.errorRate5xxFn(elapsed);
    if (delta.dbConnectionPoolFn) dbConnectionPool += delta.dbConnectionPoolFn(elapsed);
  });

  // Clamp values to reasonable bounds
  latencyP50 = Math.max(1, latencyP50);
  latencyP95 = Math.max(latencyP50, latencyP95);
  latencyP99 = Math.max(latencyP95, latencyP99);
  errorRate5xx = Math.max(0, Math.min(100, errorRate5xx));
  errorRate4xx = Math.max(0, Math.min(100, errorRate4xx));
  dbConnectionPool = Math.max(0, Math.min(200, dbConnectionPool));
  dbCpu = Math.max(0, Math.min(100, dbCpu));
  dbMemory = Math.max(0, Math.min(100, dbMemory));
  checkoutCpu = Math.max(0, checkoutCpu);
  checkoutMemory = Math.max(0, checkoutMemory);
  analyticsCpu = Math.max(0, Math.min(100, analyticsCpu));
  kafkaLag = Math.max(0, kafkaLag);
  redisCpu = Math.max(0, Math.min(100, redisCpu));
  redisMemory = Math.max(0, Math.min(100, redisMemory));
  qps = Math.max(0, qps);

  return {
    timestamp: virtualTimeSeconds,
    latencyP50: Math.round(latencyP50 * 10) / 10,
    latencyP95: Math.round(latencyP95 * 10) / 10,
    latencyP99: Math.round(latencyP99 * 10) / 10,
    errorRate5xx: Math.round(errorRate5xx * 100) / 100,
    errorRate4xx: Math.round(errorRate4xx * 100) / 100,
    dbConnectionPool: Math.round(dbConnectionPool),
    dbCpu: Math.round(dbCpu * 10) / 10,
    dbMemory: Math.round(dbMemory * 10) / 10,
    checkoutCpu: Math.round(checkoutCpu),
    checkoutMemory: Math.round(checkoutMemory),
    analyticsCpu: Math.round(analyticsCpu * 10) / 10,
    kafkaLag: Math.round(kafkaLag),
    redisCpu: Math.round(redisCpu * 10) / 10,
    redisMemory: Math.round(redisMemory * 10) / 10,
    qps: Math.round(qps),
  };
}

function calculateServiceHealth(
  serviceId: ServiceId,
  telemetry: TelemetrySnapshot,
  scenario: Scenario
): 'healthy' | 'degraded' | 'critical' | 'unknown' {
  switch (serviceId) {
    case 'checkout-svc':
      if (telemetry.latencyP99 > 5000 || telemetry.errorRate5xx > 20) return 'critical';
      if (telemetry.latencyP99 > 1000 || telemetry.errorRate5xx > 5) return 'degraded';
      return 'healthy';
    case 'analytics-sync':
      if (telemetry.analyticsCpu > 80) return 'degraded';
      return 'healthy';
    case 'postgres-primary':
      if (telemetry.dbConnectionPool >= 190 || telemetry.dbCpu > 90) return 'critical';
      if (telemetry.dbConnectionPool >= 150 || telemetry.dbCpu > 70) return 'degraded';
      return 'healthy';
    case 'redis-catalog':
      if (telemetry.redisCpu > 90 || telemetry.redisMemory > 90) return 'critical';
      if (telemetry.redisCpu > 70 || telemetry.redisMemory > 70) return 'degraded';
      return 'healthy';
    case 'payment-gateway':
      if (telemetry.kafkaLag > 100000) return 'critical';
      if (telemetry.kafkaLag > 10000) return 'degraded';
      return 'healthy';
    default:
      return 'unknown';
  }
}

// ============================================================================
// Simulation Advancement (Tick Engine)
// ============================================================================

export function advanceSimulation(
  state: SimulationState,
  realTimeDeltaMs: number
): SimulationState {
  if (state.isPaused) {
    return state;
  }

  // Calculate virtual time advancement based on speed
  const speedMultiplier = getSpeedMultiplier(state.speed);
  const virtualTimeDelta = (realTimeDeltaMs / 1000) * speedMultiplier;
  const newVirtualTime = state.virtualTimeSeconds + virtualTimeDelta;

  // Generate new telemetry
  const random = createSeededRandom(JITTER_SEED + Math.floor(newVirtualTime * 1000));
  const newTelemetry = generateTelemetrySnapshot(
    state.scenario,
    newVirtualTime,
    state.activeMitigations,
    random
  );

  // Generate new logs for the time window
  const newLogs = generateLogStream(
    state.scenario,
    state.virtualTimeSeconds,
    newVirtualTime,
    random
  );

  // Update connection pool state
  const newConnectionPool: ConnectionPoolState = {
    total: 200,
    active: Math.min(200, Math.floor(newTelemetry.dbConnectionPool * 0.6)),
    idle: Math.max(0, 200 - Math.floor(newTelemetry.dbConnectionPool)),
    idleInTransaction: Math.floor(newTelemetry.dbConnectionPool * 0.95),
    waiting: Math.floor(newTelemetry.dbConnectionPool * 0.1),
    maxWaitTimeMs: newTelemetry.latencyP99 > 5000 ? newTelemetry.latencyP99 : 0,
  };

  // Update service health
  const newServices: Record<ServiceId, Service> = { ...state.services };
  Object.keys(newServices).forEach((serviceId) => {
    const svc = newServices[serviceId as ServiceId];
    newServices[serviceId as ServiceId] = {
      ...svc,
      health: calculateServiceHealth(serviceId as ServiceId, newTelemetry, state.scenario),
      lastUpdated: Date.now(),
    };
  });

  // Update active mitigations (check for completion)
  const newActiveMitigations = state.activeMitigations.map((m) => {
    const mitigationDef = state.scenario.mitigations.find((mit) => mit.id === m.id);
    if (!mitigationDef) return m;
    const elapsed = newVirtualTime - m.appliedAt;
    if (elapsed >= mitigationDef.executionLatencySeconds && m.status === 'in-progress') {
      return { ...m, status: 'success' as MitigationStatus };
    }
    return m;
  });

  // Move completed mitigations to history
  const completedMitigations = newActiveMitigations.filter(
    (m) => m.status === 'success' || m.status === 'failed' || m.status === 'worsened'
  );
  const stillActive = newActiveMitigations.filter(
    (m) => m.status === 'in-progress' || m.status === 'pending'
  );

  const newMitigationHistory = [
    ...state.mitigationHistory,
    ...completedMitigations.filter((m) => !state.mitigationHistory.some((hm) => hm.id === m.id)),
  ];

  // Trim history buffers
  const trimmedTelemetryHistory = [...state.telemetryHistory, newTelemetry].slice(-300); // Keep 5 minutes at 1x
  const trimmedLogs = [...state.logs, ...newLogs].slice(-MAX_LOG_BUFFER_SIZE);

  return {
    ...state,
    virtualTimeSeconds: newVirtualTime,
    telemetry: newTelemetry,
    telemetryHistory: trimmedTelemetryHistory,
    logs: trimmedLogs,
    services: newServices,
    connectionPool: newConnectionPool,
    activeMitigations: stillActive,
    mitigationHistory: newMitigationHistory,
  };
}

function getSpeedMultiplier(speed: SimulationSpeed): number {
  switch (speed) {
    case 'paused': return 0;
    case '1x': return 1;
    case '2x': return 2;
    case '5x': return 5;
    default: return 1;
  }
}

// ============================================================================
// Mitigation Application
// ============================================================================

export function applyMitigation(
  state: SimulationState,
  mitigationId: MitigationId,
  parameters?: Record<string, unknown>
): SimulationState {
  const mitigationDef = state.scenario.mitigations.find((m) => m.id === mitigationId);
  if (!mitigationDef) {
    throw new Error(`Mitigation not found: ${mitigationId}`);
  }

  // Check if already applied
  const alreadyActive = state.activeMitigations.some((m) => m.id === mitigationId);
  const alreadyInHistory = state.mitigationHistory.some((m) => m.id === mitigationId);
  if (alreadyActive || alreadyInHistory) {
    return state; // Idempotent
  }

  const newMitigation = {
    id: mitigationId,
    name: mitigationDef.name,
    description: mitigationDef.description,
    status: 'in-progress' as MitigationStatus,
    appliedAt: state.virtualTimeSeconds,
    executionLatencySeconds: mitigationDef.executionLatencySeconds,
    blastRadiusRisk: mitigationDef.blastRadiusRisk,
    parameters: parameters || {},
    result: null,
  };

  // Determine if mitigation will worsen things (for destructive traps)
  let willWorsen = false;
  if (mitigationId === 'scaleup-checkout' && state.telemetry.dbConnectionPool > 150) {
    willWorsen = true;
  }
  if (mitigationId === 'restart-db' && state.telemetry.dbConnectionPool > 100) {
    willWorsen = true;
  }

  // For immediate-effect mitigations, mark as success/failed right away
  // For others, they'll complete after executionLatencySeconds
  const immediateEffect = ['kill-idle-connections', 'enable-rate-limiting'].includes(mitigationId);
  if (immediateEffect) {
    newMitigation.status = willWorsen ? 'worsened' : 'success';
    newMitigation.result = willWorsen
      ? 'Action increased connection pressure and worsened latency'
      : 'Action applied successfully, metrics improving';
  }

  const newActiveMitigations = [...state.activeMitigations, newMitigation];

  // Record audit event
  const newAuditJournal = recordAuditEvent(state, {
    type: 'mitigation_triggered',
    timestamp: state.virtualTimeSeconds,
    details: {
      mitigationId,
      mitigationName: mitigationDef.name,
      blastRadiusRisk: mitigationDef.blastRadiusRisk,
      parameters,
      virtualTime: state.virtualTimeSeconds,
    },
  });

  return {
    ...state,
    activeMitigations: newActiveMitigations,
    auditJournal: newAuditJournal,
  };
}

// ============================================================================
// Audit Journal
// ============================================================================

export function recordAuditEvent(
  state: SimulationState,
  event: Omit<AuditEvent, 'id' | 'sequence'>
): SimulationState {
  const newEvent: AuditEvent = {
    ...event,
    id: uuidv4(),
    sequence: state.auditJournal.length + 1,
  };

  const newJournal = [...state.auditJournal, newEvent].slice(-MAX_AUDIT_BUFFER_SIZE);

  return {
    ...state,
    auditJournal: newJournal,
  };
}

// ============================================================================
// Scoring Engine
// ============================================================================

export function calculateScore(state: SimulationState): SimulationState['rubricScores'] {
  const audit = state.auditJournal;
  const mitigations = state.mitigationHistory;
  const virtualTime = state.virtualTimeSeconds;

  // Find key timestamps
  const firstDiagnosticCommand = audit.find(
    (e) => e.type === 'command_executed' && isDiagnosticCommand(e.details?.command)
  );
  const firstMitigation = audit.find((e) => e.type === 'mitigation_triggered');
  const successfulMitigation = mitigations.find((m) => m.status === 'success');
  const destructiveMitigation = mitigations.find((m) => m.status === 'worsened');

  // Calculate MTTC (Mean Time To Containment)
  let mttcSeconds: number | null = null;
  if (successfulMitigation) {
    mttcSeconds = successfulMitigation.appliedAt - 200; // Incident started at T+200
  }

  // 1. Telemetry Literacy (25%)
  let telemetryLiteracy = 1; // Default: Unsatisfactory
  const checkedLatency = audit.some((e) => e.type === 'chart_interaction' && e.details?.chart === 'latency');
  const checkedErrors = audit.some((e) => e.type === 'chart_interaction' && e.details?.chart === 'errors');
  const checkedSaturation = audit.some((e) => e.type === 'chart_interaction' && e.details?.chart === 'saturation');
  const checkedConnectionPool = audit.some(
    (e) => e.type === 'command_executed' && e.details?.command?.includes('pg_stat_activity')
  );
  const correlatedDeployment = audit.some(
    (e) => e.type === 'command_executed' && e.details?.command?.includes('analytics-sync')
  );

  if (checkedLatency && checkedErrors && checkedSaturation && checkedConnectionPool && correlatedDeployment) {
    telemetryLiteracy = 3; // Staff+
  } else if ((checkedLatency || checkedErrors) && (checkedConnectionPool || checkedSaturation)) {
    telemetryLiteracy = 2; // Senior
  }

  // Penalty: dispatched destructive restart without checking connection state
  const restartedDbWithoutCheck = audit.some(
    (e) => e.type === 'mitigation_triggered' && e.details?.mitigationId === 'restart-db'
  ) && !checkedConnectionPool;
  if (restartedDbWithoutCheck) {
    telemetryLiteracy = Math.max(1, telemetryLiteracy - 1);
  }

  // 2. Diagnostic Rigor (25%)
  let hypothesisRigor = 1;
  const usedSpecificProbes = audit.filter(
    (e) => e.type === 'command_executed' && isSpecificProbe(e.details?.command)
  ).length;
  const usedGenericLogs = audit.filter(
    (e) => e.type === 'command_executed' && isGenericLogCommand(e.details?.command)
  ).length;
  const hypothesizedBeforeActing = firstDiagnosticCommand && firstMitigation &&
    firstDiagnosticCommand.timestamp < firstMitigation.timestamp;

  if (hypothesizedBeforeActing && usedSpecificProbes >= 2 && usedSpecificProbes > usedGenericLogs) {
    hypothesisRigor = 3; // Staff+
  } else if (hypothesizedBeforeActing && (usedSpecificProbes >= 1 || usedGenericLogs >= 2)) {
    hypothesisRigor = 2; // Senior
  }

  // 3. Blast Radius Control (30%)
  let blastRadiusControl = 1;
  const selectedMinimalBlastRadius = mitigations.some(
    (m) => m.id === 'rollback-analytics' || m.id === 'kill-idle-connections'
  ) && !destructiveMitigation;
  const selectedDestructive = !!destructiveMitigation;

  if (selectedMinimalBlastRadius && !selectedDestructive) {
    blastRadiusControl = 3; // Staff+
  } else if (!selectedDestructive && mitigations.length > 0) {
    blastRadiusControl = 2; // Senior
  } else if (selectedDestructive) {
    blastRadiusControl = 1; // Catastrophic failure trap
  }

  // 4. RCA & Remediation (20%)
  let rcaRemediation = 1;
  const hasRcaDraft = state.rcaDraft.rootCause.length > 50;
  const identifiedRootCause = state.rcaDraft.rootCause.toLowerCase().includes('analytics-sync') ||
    state.rcaDraft.rootCause.toLowerCase().includes('goroutine') ||
    state.rcaDraft.rootCause.toLowerCase().includes('connection leak');
  const hasPreventativeActions = state.rcaDraft.actionItems.length > 30;

  if (hasRcaDraft && identifiedRootCause && hasPreventativeActions) {
    rcaRemediation = 3; // Staff+
  } else if (hasRcaDraft && (identifiedRootCause || hasPreventativeActions)) {
    rcaRemediation = 2; // Senior
  }

  // Overall score calculation
  const weights = { telemetryLiteracy: 0.25, hypothesisRigor: 0.25, blastRadiusControl: 0.30, rcaRemediation: 0.20 };
  const weightedSum =
    telemetryLiteracy * weights.telemetryLiteracy +
    hypothesisRigor * weights.hypothesisRigor +
    blastRadiusControl * weights.blastRadiusControl +
    rcaRemediation * weights.rcaRemediation;

  let overall: 1 | 2 | 3;
  if (weightedSum >= 2.5) overall = 3;
  else if (weightedSum >= 1.7) overall = 2;
  else overall = 1;

  // MTTC tier adjustment
  if (mttcSeconds !== null) {
    if (mttcSeconds < 360 && overall < 3) overall = 3; // < 6 min -> Staff+
    else if (mttcSeconds < 720 && overall < 2) overall = 2; // < 12 min -> Senior
    else if (mttcSeconds > 900) overall = 1; // > 15 min -> Unsatisfactory
  }

  return {
    telemetryLiteracy,
    hypothesisRigor,
    blastRadiusControl,
    rcaRemediation,
    overall,
    mttcSeconds,
  };
}

function isDiagnosticCommand(command?: string): boolean {
  if (!command) return false;
  const diagnosticPatterns = [
    'pg_stat_activity',
    'kubectl top',
    'kubectl describe',
    'kubectl logs',
    'curl.*health',
    'psql.*connection',
  ];
  return diagnosticPatterns.some((p) => new RegExp(p).test(command));
}

function isSpecificProbe(command?: string): boolean {
  if (!command) return false;
  const specificPatterns = [
    'pg_stat_activity',
    'analytics-sync',
    'kubectl logs.*analytics-sync',
    'kubectl describe.*analytics-sync',
  ];
  return specificPatterns.some((p) => new RegExp(p).test(command));
}

function isGenericLogCommand(command?: string): boolean {
  if (!command) return false;
  return /kubectl logs (?!.*analytics-sync)/.test(command) || /kubectl logs --tail=\d+$/.test(command);
}

// ============================================================================
// Utility Exports
// ============================================================================

export function getScenarioCatalog(): ScenarioCatalog {
  return SCENARIO_CATALOG;
}

export function formatVirtualTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `T+${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function parseVirtualTime(timeStr: string): number {
  const match = timeStr.match(/T\+(\d+):(\d+)/);
  if (!match) return 0;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

// ============================================================================
// Terminal Command Simulation Helpers
// ============================================================================

export function simulateKubectlGetPods(state: SimulationState): string {
  return getMockPods(state.scenarioId, state.virtualTimeSeconds);
}

export function simulateKubectlTopPods(state: SimulationState): string {
  return getMockTopOutput(state.scenarioId, state.virtualTimeSeconds);
}

export function simulateKubectlLogs(state: SimulationState, podName: string, tail?: number): string {
  const logs = state.logs
    .filter((l) => l.podName === podName)
    .slice(-(tail || 20))
    .map((l) => `${l.timestamp} [${l.severity}] ${l.message}`)
    .join('\n');
  return logs || `No logs found for pod: ${podName}`;
}

export function simulatePsqlQuery(state: SimulationState, query: string): string {
  return getMockPsqlOutput(state.scenarioId, state.virtualTimeSeconds, query);
}

export function simulateCurlHealth(state: SimulationState, url: string): string {
  return getMockCurlOutput(state.scenarioId, state.virtualTimeSeconds, url);
}

export function simulateGrep(state: SimulationState, pattern: string, source?: string): string {
  const logs = source
    ? source.split('\n')
    : state.logs.map((l) => `${l.timestamp} [${l.severity}] ${l.podName} ${l.message}`);
  const regex = new RegExp(pattern, 'i');
  return logs.filter((line) => regex.test(line)).join('\n') || '(no matches)';
}

// ============================================================================
// State Selectors (for UI components)
// ============================================================================

export function getTelemetryHistoryForChart(
  state: SimulationState,
  metric: keyof TelemetrySnapshot,
  timeRangeSeconds: number = 300
): MetricPoint[] {
  const cutoff = state.virtualTimeSeconds - timeRangeSeconds;
  return state.telemetryHistory
    .filter((t) => t.timestamp >= cutoff)
    .map((t) => ({
      timestamp: t.timestamp,
      value: t[metric] as number,
    }));
}

export function getFilteredLogs(
  state: SimulationState,
  filters: { search?: string; service?: string; levels?: LogSeverity[] }
): LogEntry[] {
  let logs = state.logs;

  if (filters.search) {
    const regex = new RegExp(filters.search, 'i');
    logs = logs.filter((l) => regex.test(l.message) || regex.test(l.podName));
  }

  if (filters.service && filters.service !== 'all') {
    logs = logs.filter((l) => l.serviceId === filters.service);
  }

  if (filters.levels && filters.levels.length > 0) {
    logs = logs.filter((l) => filters.levels!.includes(l.severity));
  }

  return logs.slice(-500); // Return last 500 matching logs
}

export function getActiveAlerts(state: SimulationState): Array<{ id: string; severity: 'critical' | 'warning'; message: string }> {
  const alerts: Array<{ id: string; severity: 'critical' | 'warning'; message: string }> = [];
  const t = state.telemetry;

  if (t.latencyP99 > 5000) {
    alerts.push({
      id: 'latency-p99-critical',
      severity: 'critical',
      message: `Checkout Service P99 latency: ${t.latencyP99.toFixed(0)}ms (SLA: 150ms)`,
    });
  } else if (t.latencyP99 > 1000) {
    alerts.push({
      id: 'latency-p99-warning',
      severity: 'warning',
      message: `Checkout Service P99 latency elevated: ${t.latencyP99.toFixed(0)}ms`,
    });
  }

  if (t.errorRate5xx > 20) {
    alerts.push({
      id: 'error-rate-critical',
      severity: 'critical',
      message: `HTTP 5xx error rate: ${t.errorRate5xx.toFixed(1)}%`,
    });
  } else if (t.errorRate5xx > 5) {
    alerts.push({
      id: 'error-rate-warning',
      severity: 'warning',
      message: `HTTP 5xx error rate elevated: ${t.errorRate5xx.toFixed(1)}%`,
    });
  }

  if (t.dbConnectionPool >= 190) {
    alerts.push({
      id: 'db-pool-critical',
      severity: 'critical',
      message: `Database connection pool exhausted: ${t.dbConnectionPool}/200`,
    });
  } else if (t.dbConnectionPool >= 150) {
    alerts.push({
      id: 'db-pool-warning',
      severity: 'warning',
      message: `Database connection pool high: ${t.dbConnectionPool}/200`,
    });
  }

  return alerts;
}