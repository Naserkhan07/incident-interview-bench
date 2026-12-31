import { ScenarioId, MitigationId, TelemetrySeries } from '../types/incident';

// ============================================================================
// Local Types (not exported from shared types module)
// ============================================================================

interface ServiceMetrics {
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  errorRate: number;
  cpuUsage: number;
  memoryUsage: number;
  connectionPoolUsage: number;
  qps: number;
}

interface TelemetryPoint {
  timestamp: number;
  value: number;
}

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

const MITIGATION_DELTAS: Record<string, MitigationDeltaConfig> = {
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
    return Math.max(0, baseValue * (1 + multiplier));
  }
  return baseValue * (1 + multiplier);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

// ============================================================================
// Telemetry Series Generation
// ============================================================================

function buildEmptyTelemetrySeries(): TelemetrySeries {
  return {
    latency: [],
    errors: [],
    saturation: [],
    traffic: [],
  };
}

type TelemetrySeriesKey = keyof TelemetrySeries;

function getSeriesPoint(
  series: TelemetrySeries,
  key: TelemetrySeriesKey,
  index: number
): import('../types/incident').MetricPoint | undefined {
  return series[key][index];
}

function generateMetricPoint(