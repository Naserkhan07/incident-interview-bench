import { ScenarioId, MitigationId, TelemetrySeries, TelemetryPoint, ServiceMetrics } from '../types/incident';

// ============================================================================
// Seeded Random Number Generator (deterministic)
// ============================================================================

class SeededRandom {
  private seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  next(): number {
    // Xorshift32 algorithm - fast, good quality, deterministic
    this.seed ^= this.seed << 13;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 0x100000000;
  }

  nextGaussian(mean = 0, stdDev = 1): number {
    // Box-Muller transform for normal distribution
    const u1 = this.next();
    const u2 = this.next();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * stdDev;
  }

  nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}

// ============================================================================
// Configuration Constants
// ============================================================================

const SIMULATION_DURATION_SECONDS = 1800; // 30 minutes
const SAMPLE_INTERVAL_SECONDS = 5; // Data point every 5 seconds
const NUM_SAMPLES = SIMULATION_DURATION_SECONDS / SAMPLE_INTERVAL_SECONDS;

// Base metrics for healthy state
const BASELINE_METRICS: Record<string, ServiceMetrics> = {
  'checkout-svc': {
    latencyP50: 45,
    latencyP95: 120,
    latencyP99: 150,
    errorRate: 0.001,
    cpuUsage: 0.35,
    memoryUsage: 0.45,
    connectionPoolUsage: 0.3,
    qps: 1200,
  },
  'analytics-sync': {
    latencyP50: 80,
    latencyP95: 200,
    latencyP99: 300,
    errorRate: 0.002,
    cpuUsage: 0.25,
    memoryUsage: 0.35,
    connectionPoolUsage: 0.15,
    qps: 50,
  },
  'payment-gateway': {
    latencyP50: 60,
    latencyP95: 180,
    latencyP99: 250,
    errorRate: 0.0005,
    cpuUsage: 0.3,
    memoryUsage: 0.4,
    connectionPoolUsage: 0.2,
    qps: 800,
  },
  'postgres-primary': {
    latencyP50: 5,
    latencyP95: 15,
    latencyP99: 30,
    errorRate: 0,
    cpuUsage: 0.2,
    memoryUsage: 0.6,
    connectionPoolUsage: 0.4,
    qps: 2000,
  },
  'redis-catalog': {
    latencyP50: 2,
    latencyP95: 5,
    latencyP99: 10,
    errorRate: 0,
    cpuUsage: 0.15,
    memoryUsage: 0.7,
    connectionPoolUsage: 0.25,
    qps: 5000,
  },
};

// ============================================================================
// Scenario Curve Definitions
// ============================================================================

interface ScenarioCurveConfig {
  // Time in seconds when the incident starts degrading
  incidentStart: number;
  // Duration of degradation ramp-up
  rampDuration: number;
  // Peak severity multipliers
  peakMultipliers: Partial<ServiceMetrics>;
  // Which services are affected
  affectedServices: string[];
  // Custom curve function for specific metrics
  customCurves?: Record<string, (t: number, progress: number) => number>;
}

const SCENARIO_CURVES: Record<ScenarioId, ScenarioCurveConfig> = {
  'scenario-db-pool-exhaustion': {
    incidentStart: 200, // T+3:20
    rampDuration: 120, // 2 minutes to peak
    affectedServices: ['checkout-svc', 'analytics-sync', 'postgres-primary'],
    peakMultipliers: {
      latencyP99: 80, // 150ms -> 12,000ms
      latencyP95: 50,
      latencyP50: 20,
      errorRate: 38000, // 0.001 -> 38%
      connectionPoolUsage: 2.5, // 0.3 -> 1.0 (capped at 1.0)
      cpuUsage: 0.5, // DB CPU stays low
    },
    customCurves: {
      // Connection pool exhaustion follows a logistic curve
      connectionPoolUsage: (t: number, progress: number) => {
        // Rapid saturation once pool hits ~80%
        return 1 / (1 + Math.exp(-12 * (progress - 0.6)));
      },
      // Error rate spikes when pool exhausted
      errorRate: (t: number, progress: number) => {
        if (progress < 0.5) return 0;
        return Math.min(0.5, Math.pow((progress - 0.5) * 2, 2) * 0.38);
      },
    },
  },
  'scenario-kafka-rebalance': {
    incidentStart: 180, // T+3:00
    rampDuration: 60, // 1 minute to peak
    affectedServices: ['payment-gateway', 'checkout-svc'],
    peakMultipliers: {
      latencyP99: 100,
      latencyP95: 80,
      errorRate: 50000, // 50% timeout
      cpuUsage: 3, // Consumer CPU spikes during rebalance
      qps: 0.01, // Near zero throughput
    },
    customCurves: {
      // Rebalance storm: periodic spikes every ~30s
      latencyP99: (t: number, progress: number) => {
        const cycle = Math.sin((t - 180) * 0.2) * 0.3 + 0.7;
        return progress * cycle * 100;
      },
      qps: (t: number, progress: number) => {
        // Throughput drops to near zero during rebalance
        return Math.max(0.01, 1 - progress * 0.99);
      },
    },
  },
  'scenario-cache-stampede': {
    incidentStart: 120, // T+2:00
    rampDuration: 180, // 3 minutes to peak
    affectedServices: ['checkout-svc', 'redis-catalog', 'postgres-primary'],
    peakMultipliers: {
      latencyP99: 30,
      latencyP95: 25,
      errorRate: 2000, // 2% errors
      cpuUsage: 5, // Redis CPU 100%
      memoryUsage: 1.2,
      qps: 0.5, // Half throughput
    },
    customCurves: {
      // Stampede: exponential growth as TTL expires
      cpuUsage: (t: number, progress: number) => {
        const redisProgress = Math.min(1, (t - 120) / 180);
        return Math.min(1, 0.15 + redisProgress * 0.85);
      },
      // DB IOPS throttled
      latencyP99: (t: number, progress: number) => {
        const dbProgress = Math.min(1, Math.max(0, (t - 180) / 120));
        return 1 + dbProgress * 29;
      },
    },
  },
};

// ============================================================================
// Mitigation Delta Definitions
// ============================================================================

interface MitigationDeltaConfig {
  // Execution latency in seconds (time before effect starts)
  executionLatency: number;
  // Duration for full effect to take place
  rampDuration: number;
  // Maximum effect multipliers (negative = improvement)
  effectMultipliers: Partial<ServiceMetrics>;
  // Services affected by this mitigation
  affectedServices: string[];
  // Whether this mitigation can worsen things if applied incorrectly
  riskFactor: number; // 0-1, higher = more risk of negative side effects
  // Custom recovery curves
  customCurves?: Record<string, (t: number, progress: number) => number>;
}

const MITIGATION_DELTAS: Record<MitigationId, MitigationDeltaConfig> = {
  'rollback-analytics': {
    executionLatency: 15, // 15s to rollout
    rampDuration: 60, // 1 minute for connections to drain
    affectedServices: ['analytics-sync', 'checkout-svc', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: -0.95, // 95% recovery
      latencyP95: -0.95,
      latencyP50: -0.9,
      errorRate: -0.99,
      connectionPoolUsage: -0.9,
      cpuUsage: -0.3,
    },
    riskFactor: 0.05,
    customCurves: {
      // Gradual connection drain
      connectionPoolUsage: (t: number, progress: number) => {
        return -0.9 * (1 - Math.exp(-progress * 3));
      },
    },
  },
  'scaleup-checkout': {
    executionLatency: 30, // 30s for pods to start
    rampDuration: 120, // 2 minutes to stabilize
    affectedServices: ['checkout-svc', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: 0.5, // Initially worse due to more connections
      latencyP95: 0.3,
      errorRate: 0.2,
      connectionPoolUsage: 0.4, // More pods = more connections
      cpuUsage: 0.3,
      memoryUsage: 0.2,
      qps: 0.1, // Slight capacity increase
    },
    riskFactor: 0.8, // High risk - can crash DB
    customCurves: {
      // Connection pool gets worse before better (if ever)
      connectionPoolUsage: (t: number, progress: number) => {
        if (progress < 0.5) return 0.4 * progress * 2; // Gets worse
        return 0.4 * (1 - (progress - 0.5) * 2); // Then slowly improves
      },
    },
  },
  'restart-db': {
    executionLatency: 60, // 1 minute for restart
    rampDuration: 180, // 3 minutes to recover
    affectedServices: ['postgres-primary', 'checkout-svc', 'analytics-sync', 'payment-gateway'],
    effectMultipliers: {
      latencyP99: 2, // Massive spike during restart
      latencyP95: 1.5,
      errorRate: 1, // 100% errors during restart
      connectionPoolUsage: -1, // Resets to 0
      cpuUsage: 0.5,
      qps: -0.99,
    },
    riskFactor: 0.95, // Extremely risky
    customCurves: {
      // Complete outage during restart
      errorRate: (t: number, progress: number) => {
        if (progress < 0.3) return 1; // 100% errors
        if (progress < 0.7) return 0.5; // Partial recovery
        return -0.9 * (progress - 0.7) / 0.3; // Then improves
      },
      latencyP99: (t: number, progress: number) => {
        if (progress < 0.3) return 100; // Massive latency
        if (progress < 0.7) return 20;
        return -0.8 * (progress - 0.7) / 0.3;
      },
    },
  },
  'kill-idle-conns': {
    executionLatency: 5, // Near instant
    rampDuration: 30, // 30 seconds for effect
    affectedServices: ['postgres-primary', 'checkout-svc', 'analytics-sync'],
    effectMultipliers: {
      latencyP99: -0.6,
      latencyP95: -0.5,
      errorRate: -0.7,
      connectionPoolUsage: -0.7,
      cpuUsage: -0.1,
    },
    riskFactor: 0.1,
    customCurves: {
      connectionPoolUsage: (t: number, progress: number) => {
        return -0.7 * Math.min(1, progress * 2);
      },
    },
  },
  'enable-rate-limiting': {
    executionLatency: 10,
    rampDuration: 20,
    affectedServices: ['checkout-svc', 'payment-gateway', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: -0.4,
      latencyP95: -0.3,
      errorRate: -0.3, // Sheds load, reduces errors
      connectionPoolUsage: -0.3,
      cpuUsage: -0.2,
      qps: -0.3, // Drops 30% traffic
    },
    riskFactor: 0.2,
    customCurves: {
      qps: (t: number, progress: number) => {
        return -0.3 * progress;
      },
    },
  },
};

// ============================================================================
// Core Calculation Functions
// ============================================================================

function calculateScenarioProgress(t: number, config: ScenarioCurveConfig): number {
  if (t < config.incidentStart) return 0;
  const elapsed = t - config.incidentStart;
  if (elapsed >= config.rampDuration) return 1;
  return elapsed / config.rampDuration;
}

function calculateMitigationProgress(
  t: number,
  appliedAt: number,
  config: MitigationDeltaConfig
): number {
  const elapsed = t - appliedAt - config.executionLatency;
  if (elapsed <= 0) return 0;
  if (elapsed >= config.rampDuration) return 1;
  return elapsed / config.rampDuration;
}

function applyCurve(
  baseValue: number,
  multiplier: number,
  isReduction: boolean
): number {
  if (isReduction) {
    return baseValue * (1 + multiplier); // multiplier is negative
  }
  return baseValue * (1 + multiplier);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ============================================================================
// Main Telemetry Calculation
// ============================================================================

interface ActiveMitigation {
  id: MitigationId;
  appliedAt: number;
}

function computeMetricsAtTime(
  t: number,
  scenarioId: ScenarioId,
  activeMitigations: ActiveMitigation[],
  serviceId: string,
  rng: SeededRandom
): ServiceMetrics {
  const baseline = BASELINE_METRICS[serviceId];
  if (!baseline) {
    // Return default baseline for unknown services
    return {
      latencyP50: 50,
      latencyP95: 150,
      latencyP99: 200,
      errorRate: 0.001,
      cpuUsage: 0.3,
      memoryUsage: 0.4,
      connectionPoolUsage: 0.2,
      qps: 100,
    };
  }

  const scenarioConfig = SCENARIO_CURVES[scenarioId];
  const scenarioProgress = calculateScenarioProgress(t, scenarioConfig);
  const isAffected = scenarioConfig.affectedServices.includes(serviceId);

  // Start with baseline
  let metrics: ServiceMetrics = { ...baseline };

  // Apply scenario curve if service is affected
  if (isAffected && scenarioProgress > 0) {
    const peak = scenarioConfig.peakMultipliers;
    const custom = scenarioConfig.customCurves || {};

    // Latency
    if (peak.latencyP99 !== undefined) {
      const mult = custom.latencyP99 ? custom.latencyP99(t, scenarioProgress) : peak.latencyP99;
      metrics.latencyP99 = baseline.latencyP99 * (1 + mult * scenarioProgress);
    }
    if (peak.latencyP95 !== undefined) {
      const mult = custom.latencyP95 ? custom.latencyP95(t, scenarioProgress) : peak.latencyP95;
      metrics.latencyP95 = baseline.latencyP95 * (1 + mult * scenarioProgress);
    }
    if (peak.latencyP50 !== undefined) {
      const mult = custom.latencyP50 ? custom.latencyP50(t, scenarioProgress) : peak.latencyP50;
      metrics.latencyP50 = baseline.latencyP50 * (1 + mult * scenarioProgress);
    }

    // Error rate
    if (peak.errorRate !== undefined) {
      const mult = custom.errorRate ? custom.errorRate(t, scenarioProgress) : peak.errorRate;
      metrics.errorRate = Math.min(1, baseline.errorRate + mult * scenarioProgress);
    }

    // CPU
    if (peak.cpuUsage !== undefined) {
      const mult = custom.cpuUsage ? custom.cpuUsage(t, scenarioProgress) : peak.cpuUsage;
      metrics.cpuUsage = clamp(baseline.cpuUsage * (1 + mult * scenarioProgress), 0, 1);
    }

    // Memory
    if (peak.memoryUsage !== undefined) {
      const mult = custom.memoryUsage ? custom.memoryUsage(t, scenarioProgress) : peak.memoryUsage;
      metrics.memoryUsage = clamp(baseline.memoryUsage * (1 + mult * scenarioProgress), 0, 1.5);
    }

    // Connection pool
    if (peak.connectionPoolUsage !== undefined) {
      const mult = custom.connectionPoolUsage
        ? custom.connectionPoolUsage(t, scenarioProgress)
        : peak.connectionPoolUsage;
      metrics.connectionPoolUsage = clamp(
        baseline.connectionPoolUsage * (1 + mult * scenarioProgress),
        0,
        1
      );
    }

    // QPS
    if (peak.qps !== undefined) {
      const mult = custom.qps ? custom.qps(t, scenarioProgress) : peak.qps;
      metrics.qps = baseline.qps * (1 + mult * scenarioProgress);
    }
  }

  // Apply mitigation deltas
  for (const mitigation of activeMitigations) {
    const mitigationConfig = MITIGATION_DELTAS[mitigation.id];
    if (!mitigationConfig) continue;
    if (!mitigationConfig.affectedServices.includes(serviceId)) continue;

    const progress = calculateMitigationProgress(t, mitigation.appliedAt, mitigationConfig);
    if (progress <= 0) continue;

    const peak = mitigationConfig.effectMultipliers;
    const custom = mitigationConfig.customCurves || {};
    const isReduction = mitigationConfig.riskFactor < 0.5; // Heuristic

    // Apply each metric delta
    if (peak.latencyP99 !== undefined) {
      const mult = custom.latencyP99 ? custom.latencyP99(t, progress) : peak.latencyP99;
      metrics.latencyP99 = applyCurve(metrics.latencyP99, mult * progress, mult < 0);
    }
    if (peak.latencyP95 !== undefined) {
      const mult = custom.latencyP95 ? custom.latencyP95(t, progress) : peak.latencyP95;
      metrics.latencyP95 = applyCurve(metrics.latencyP95, mult * progress, mult < 0);
    }
    if (peak.latencyP50 !== undefined) {
      const mult = custom.latencyP50 ? custom.latencyP50(t, progress) : peak.latencyP50;
      metrics.latencyP50 = applyCurve(metrics.latencyP50, mult * progress, mult < 0);
    }
    if (peak.errorRate !== undefined) {
      const mult = custom.errorRate ? custom.errorRate(t, progress) : peak.errorRate;
      metrics.errorRate = clamp(
        metrics.errorRate + mult * progress,
        0,
        1
      );
    }
    if (peak.cpuUsage !== undefined) {
      const mult = custom.cpuUsage ? custom.cpuUsage(t, progress) : peak.cpuUsage;
      metrics.cpuUsage = clamp(
        metrics.cpuUsage + mult * progress,
        0,
        1
      );
    }
    if (peak.memoryUsage !== undefined) {
      const mult = custom.memoryUsage ? custom.memoryUsage(t, progress) : peak.memoryUsage;
      metrics.memoryUsage = clamp(
        metrics.memoryUsage + mult * progress,
        0,
        1.5
      );
    }
    if (peak.connectionPoolUsage !== undefined) {
      const mult = custom.connectionPoolUsage
        ? custom.connectionPoolUsage(t, progress)
        : peak.connectionPoolUsage;
      metrics.connectionPoolUsage = clamp(
        metrics.connectionPoolUsage + mult * progress,
        0,
        1
      );
    }
    if (peak.qps !== undefined) {
      const mult = custom.qps ? custom.qps(t, progress) : peak.qps;
      metrics.qps = Math.max(0, metrics.qps * (1 + mult * progress));
    }

    // Risk factor: chance of making things worse
    if (mitigationConfig.riskFactor > 0.5 && rng.next() < mitigationConfig.riskFactor * 0.1) {
      // Apply negative side effect
      metrics.latencyP99 *= 1 + rng.nextRange(0.1, 0.3);
      metrics.errorRate = clamp(metrics.errorRate + rng.nextRange(0.05, 0.15), 0, 1);
    }
  }

  // Add jitter (deterministic based on time and service)
  const jitterSeed = (t * 1000 + serviceId.length * 7) >>> 0;
  const jitterRng = new SeededRandom(jitterSeed);
  const jitterFactor = 0.02; // 2% jitter

  metrics.latencyP50 *= 1 + (jitterRng.next() - 0.5) * jitterFactor * 2;
  metrics.latencyP95 *= 1 + (jitterRng.next() - 0.5) * jitterFactor * 2;
  metrics.latencyP99 *= 1 + (jitterRng.next() - 0.5) * jitterFactor * 2;
  metrics.errorRate = clamp(metrics.errorRate * (1 + (jitterRng.next() - 0.5) * jitterFactor * 2), 0, 1);
  metrics.cpuUsage = clamp(metrics.cpuUsage * (1 + (jitterRng.next() - 0.5) * jitterFactor * 2), 0, 1);
  metrics.memoryUsage = clamp(metrics.memoryUsage * (1 + (jitterRng.next() - 0.5) * jitterFactor * 2), 0, 1.5);
  metrics.connectionPoolUsage = clamp(metrics.connectionPoolUsage * (1 + (jitterRng.next() - 0.5) * jitterFactor * 2), 0, 1);
  metrics.qps *= 1 + (jitterRng.next() - 0.5) * jitterFactor * 2;

  return metrics;
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Builds a complete telemetry time series for all services in a scenario.
 * Used for pre-rendering charts and initial load.
 */
export function buildTelemetrySeries(
  scenarioId: ScenarioId,
  appliedMitigations: Array<{ id: MitigationId; appliedAt: number }> = [],
  seed = 42
): TelemetrySeries {
  const rng = new SeededRandom(seed);
  const activeMitigations: ActiveMitigation[] = appliedMitigations.map((m) => ({
    id: m.id,
    appliedAt: m.appliedAt,
  }));

  const services = Object.keys(BASELINE_METRICS);
  const series: TelemetrySeries = {};

  for (const serviceId of services) {
    const points: TelemetryPoint[] = [];

    for (let i = 0; i <= NUM_SAMPLES; i++) {
      const t = i * SAMPLE_INTERVAL_SECONDS;
      const metrics = computeMetricsAtTime(t, scenarioId, activeMitigations, serviceId, rng);

      points.push({
        timestamp: t,
        latencyP50: Math.round(metrics.latencyP50 * 100) / 100,
        latencyP95: Math.round(metrics.latencyP95 * 100) / 100,
        latencyP99: Math.round(metrics.latencyP99 * 100) / 100,
        errorRate: Math.round(metrics.errorRate * 10000) / 10000,
        cpuUsage: Math.round(metrics.cpuUsage * 10000) / 10000,
        memoryUsage: Math.round(metrics.memoryUsage * 10000) / 10000,
        connectionPoolUsage: Math.round(metrics.connectionPoolUsage * 10000) / 10000,
        qps: Math.round(metrics.qps * 100) / 100,
      });
    }

    series[serviceId] = points;
  }

  return series;
}

/**
 * Gets current metrics for all services at a specific simulation time.
 * Used for real-time dashboard updates.
 */
export function getCurrentMetrics(
  scenarioId: ScenarioId,
  currentTime: number,
  appliedMitigations: Array<{ id: MitigationId; appliedAt: number }> = [],
  seed = 42
): Record<string, ServiceMetrics> {
  const rng = new SeededRandom(seed);
  const activeMitigations: ActiveMitigation[] = appliedMitigations.map((m) => ({
    id: m.id,
    appliedAt: m.appliedAt,
  }));

  const services = Object.keys(BASELINE_METRICS);
  const result: Record<string, ServiceMetrics> = {};

  for (const serviceId of services) {
    result[serviceId] = computeMetricsAtTime(
      currentTime,
      scenarioId,
      activeMitigations,
      serviceId,
      rng
    );
  }

  return result;
}

/**
 * Gets metrics for a single service at a specific time.
 * Used for terminal command outputs (kubectl top, etc.)
 */
export function getServiceMetricsAtTime(
  scenarioId: ScenarioId,
  currentTime: number,
  serviceId: string,
  appliedMitigations: Array<{ id: MitigationId; appliedAt: number }> = [],
  seed = 42
): ServiceMetrics {
  const rng = new SeededRandom(seed);
  const activeMitigations: ActiveMitigation[] = appliedMitigations.map((m) => ({
    id: m.id,
    appliedAt: m.appliedAt,
  }));

  return computeMetricsAtTime(currentTime, scenarioId, activeMitigations, serviceId, rng);
}

/**
 * Calculates the estimated time to recovery for a given mitigation.
 * Returns time in seconds from now until metrics return to healthy thresholds.
 */
export function estimateRecoveryTime(
  scenarioId: ScenarioId,
  currentTime: number,
  mitigationId: MitigationId,
  appliedMitigations: Array<{ id: MitigationId; appliedAt: number }> = [],
  seed = 42
): number {
  const mitigationConfig = MITIGATION_DELTAS[mitigationId];
  if (!mitigationConfig) return -1;

  // Simulate forward to find when key metrics recover
  const testMitigations = [...appliedMitigations, { id: mitigationId, appliedAt: currentTime }];

  for (let t = currentTime; t < SIMULATION_DURATION_SECONDS; t += 10) {
    const metrics = getCurrentMetrics(scenarioId, t, testMitigations, seed);
    const affectedServices = mitigationConfig.affectedServices;

    let allHealthy = true;
    for (const svc of affectedServices) {
      const m = metrics[svc];
      if (!m) continue;
      // Healthy thresholds
      if (m.latencyP99 > BASELINE_METRICS[svc]?.latencyP99 * 1.5) allHealthy = false;
      if (m.errorRate > BASELINE_METRICS[svc]?.errorRate * 10) allHealthy = false;
      if (m.connectionPoolUsage > 0.8) allHealthy = false;
    }

    if (allHealthy) return t - currentTime;
  }

  return -1; // No recovery within simulation window
}

/**
 * Checks if a mitigation would be catastrophic given current state.
 */
export function assessMitigationRisk(
  scenarioId: ScenarioId,
  currentTime: number,
  mitigationId: MitigationId,
  appliedMitigations: Array<{ id: MitigationId; appliedAt: number }> = [],
  seed = 42
): { riskLevel: 'low' | 'medium' | 'high' | 'catastrophic'; reason: string } {
  const mitigationConfig = MITIGATION_DELTAS[mitigationId];
  if (!mitigationConfig) return { riskLevel: 'low', reason: 'Unknown mitigation' };

  const currentMetrics = getCurrentMetrics(scenarioId, currentTime, appliedMitigations, seed);

  // Check specific dangerous combinations
  if (mitigationId === 'restart-db') {
    const pgMetrics = currentMetrics['postgres-primary'];
    if (pgMetrics && pgMetrics.connectionPoolUsage > 0.9) {
      return {
        riskLevel: 'catastrophic',
        reason: 'Restarting DB with 90%+ connection pool usage will drop all active transactions and likely cause split-brain or corruption',
      };
    }
    return { riskLevel: 'high', reason: 'Database restart causes 60-180s full outage' };
  }

  if (mitigationId === 'scaleup-checkout') {
    const pgMetrics = currentMetrics['postgres-primary'];
    const checkoutMetrics = currentMetrics['checkout-svc'];
    if (pgMetrics && pgMetrics.connectionPoolUsage > 0.8) {
      return {
        riskLevel: 'catastrophic',
        reason: 'Scaling checkout pods will create more connection attempts against exhausted pool, crashing PostgreSQL',
      };
    }
    if (checkoutMetrics && checkoutMetrics.errorRate > 0.3) {
      return {
        riskLevel: 'high',
        reason: 'Adding replicas under high error rate amplifies connection storm',
      };
    }
    return { riskLevel: 'medium', reason: 'May help if connection pool has headroom' };
  }

  if (mitigationId === 'rollback-analytics') {
    return { riskLevel: 'low', reason: 'Rollback stops connection leak at source; minimal blast radius' };
  }

  if (mitigationId === 'kill-idle-conns') {
    return { riskLevel: 'low', reason: 'Surgical removal of idle connections; frees pool slots immediately' };
  }

  if (mitigationId === 'enable-rate-limiting') {
    return { riskLevel: 'low', reason: 'Sheds 30% non-critical traffic; buys time for proper fix' };
  }

  return { riskLevel: 'medium', reason: 'Uncharacterized mitigation' };
}