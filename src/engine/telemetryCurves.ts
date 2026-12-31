import { ScenarioId, MitigationId, TelemetrySeries, MetricPoint } from '../types/incident';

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

class SeededRandom {
  private seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  next(): number {
    this.seed ^= this.seed << 13;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 0x100000000;
  }

  nextGaussian(mean = 0, stdDev = 1): number {
    const u1 = this.next();
    const u2 = this.next();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * stdDev;
  }

  nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}

const SIMULATION_DURATION_SECONDS = 1800;
const SAMPLE_INTERVAL_SECONDS = 5;
const NUM_SAMPLES = SIMULATION_DURATION_SECONDS / SAMPLE_INTERVAL_SECONDS;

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

interface ScenarioCurveConfig {
  incidentStart: number;
  rampDuration: number;
  peakMultipliers: Partial<ServiceMetrics>;
  affectedServices: string[];
  customCurves?: Record<string, (t: number, progress: number) => number>;
}

const SCENARIO_CURVES: Record<ScenarioId, ScenarioCurveConfig> = {
  'scenario-db-pool-exhaustion': {
    incidentStart: 200,
    rampDuration: 120,
    affectedServices: ['checkout-svc', 'analytics-sync', 'postgres-primary'],
    peakMultipliers: {
      latencyP99: 80,
      latencyP95: 50,
      latencyP50: 20,
      errorRate: 38000,
      connectionPoolUsage: 2.5,
      cpuUsage: 0.5,
    },
    customCurves: {
      connectionPoolUsage: (t: number, progress: number) => 1 / (1 + Math.exp(-12 * (progress - 0.6))),
      errorRate: (t: number, progress: number) => (progress < 0.5 ? 0 : Math.min(0.5, Math.pow((progress - 0.5) * 2, 2) * 0.38)),
    },
  },
  'scenario-kafka-rebalance': {
    incidentStart: 180,
    rampDuration: 60,
    affectedServices: ['payment-gateway', 'checkout-svc'],
    peakMultipliers: {
      latencyP99: 100,
      latencyP95: 80,
      errorRate: 50000,
      cpuUsage: 3,
      qps: 0.01,
    },
    customCurves: {
      latencyP99: (t: number, progress: number) => {
        const cycle = Math.sin((t - 180) * 0.2) * 0.3 + 0.7;
        return progress * cycle * 100;
      },
      qps: (t: number, progress: number) => Math.max(0.01, 1 - progress * 0.99),
    },
  },
  'scenario-cache-stampede': {
    incidentStart: 120,
    rampDuration: 180,
    affectedServices: ['checkout-svc', 'redis-catalog', 'postgres-primary'],
    peakMultipliers: {
      latencyP99: 30,
      latencyP95: 25,
      errorRate: 2000,
      cpuUsage: 5,
      memoryUsage: 1.2,
      qps: 0.5,
    },
    customCurves: {
      cpuUsage: (t: number, progress: number) => {
        const redisProgress = Math.min(1, (t - 120) / 180);
        return Math.min(1, 0.15 + redisProgress * 0.85);
      },
      latencyP99: (t: number, progress: number) => {
        const dbProgress = Math.min(1, Math.max(0, (t - 180) / 120));
        return 1 + dbProgress * 29;
      },
    },
  },
};

interface MitigationDeltaConfig {
  executionLatency: number;
  rampDuration: number;
  effectMultipliers: Partial<ServiceMetrics>;
  affectedServices: string[];
  riskFactor: number;
  customCurves?: Record<string, (t: number, progress: number) => number>;
}

const MITIGATION_DELTAS: Record<string, MitigationDeltaConfig> = {
  'rollback-analytics': {
    executionLatency: 15,
    rampDuration: 60,
    affectedServices: ['analytics-sync', 'checkout-svc', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: -0.95,
      latencyP95: -0.95,
      latencyP50: -0.9,
      errorRate: -0.99,
      connectionPoolUsage: -0.9,
      cpuUsage: -0.3,
    },
    riskFactor: 0.05,
    customCurves: {
      connectionPoolUsage: (t: number, progress: number) => -0.9 * (1 - Math.exp(-progress * 3)),
    },
  },
  'scaleup-checkout': {
    executionLatency: 30,
    rampDuration: 120,
    affectedServices: ['checkout-svc', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: 0.5,
      latencyP95: 0.3,
      errorRate: 0.2,
      connectionPoolUsage: 0.4,
      cpuUsage: 0.3,
      memoryUsage: 0.2,
      qps: 0.1,
    },
    riskFactor: 0.8,
    customCurves: {
      connectionPoolUsage: (t: number, progress: number) => {
        if (progress < 0.5) return 0.4 * progress * 2;
        return 0.4 * (1 - (progress - 0.5) * 2);
      },
    },
  },
  'restart-db': {
    executionLatency: 60,
    rampDuration: 180,
    affectedServices: ['postgres-primary', 'checkout-svc', 'analytics-sync', 'payment-gateway'],
    effectMultipliers: {
      latencyP99: 2,
      latencyP95: 1.5,
      errorRate: 1,
      connectionPoolUsage: -1,
      cpuUsage: 0.5,
      qps: -0.99,
    },
    riskFactor: 0.95,
    customCurves: {
      errorRate: (t: number, progress: number) => {
        if (progress < 0.3) return 1;
        if (progress < 0.7) return 0.5;
        return -0.9 * (progress - 0.7) / 0.3;
      },
      latencyP99: (t: number, progress: number) => {
        if (progress < 0.3) return 100;
        if (progress < 0.7) return 20;
        return -0.8 * (progress - 0.7) / 0.3;
      },
    },
  },
  'kill-idle-conns': {
    executionLatency: 5,
    rampDuration: 30,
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
      connectionPoolUsage: (t: number, progress: number) => -0.7 * Math.min(1, progress * 2),
    },
  },
  'enable-rate-limiting': {
    executionLatency: 10,
    rampDuration: 20,
    affectedServices: ['checkout-svc', 'payment-gateway', 'postgres-primary'],
    effectMultipliers: {
      latencyP99: -0.4,
      latencyP95: -0.3,
      errorRate: -0.3,
      connectionPoolUsage: -0.3,
      cpuUsage: -0.2,
      qps: -0.3,
    },
    riskFactor: 0.2,
    customCurves: {
      qps: (t: number, progress: number) => -0.3 * progress,
    },
  },
};

function calculateScenarioProgress(t: number, config: ScenarioCurveConfig): number {
  if (t < config.incidentStart) return 0;
  const elapsed = t - config.incidentStart;
  if (elapsed >= config.rampDuration) return 1;
  return elapsed / config.rampDuration;
}

function calculateMitigationProgress(t: number, config: MitigationDeltaConfig, appliedAt: number): number {
  const start = appliedAt + config.executionLatency;
  if (t < start) return 0;
  const elapsed = t - start;
  if (elapsed >= config.rampDuration) return 1;
  return elapsed / config.rampDuration;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function generateTelemetryCurves(
  scenarioId: ScenarioId,
  mitigations: MitigationId[] = []
): Record<string, TelemetrySeries> {
  const scenario = SCENARIO_CURVES[scenarioId];
  const mitigationApplicationTime = scenario.incidentStart + 120;

  const result: Record<string, TelemetrySeries> = {};

  for (const service of Object.keys(BASELINE_METRICS)) {
    const series: TelemetrySeries = {
      latency: [],
      errors: [],
      saturation: [],
      traffic: [],
    };

    for (let i = 0; i < NUM_SAMPLES; i++) {
      const t = i * SAMPLE_INTERVAL_SECONDS;
      const base = BASELINE_METRICS[service];
      const metrics: ServiceMetrics = { ...base };

      const scenarioProgress = calculateScenarioProgress(t, scenario);
      if (scenario.affectedServices.includes(service)) {
        for (const key of Object.keys(base) as (keyof ServiceMetrics)[]) {
          const multiplier = scenario.peakMultipliers[key];
          const customCurve = scenario.customCurves?.[key];
          if (customCurve) {
            const customValue = customCurve(t, scenarioProgress);
            if (typeof customValue === 'number' && Number.isFinite(customValue)) {
              (metrics as Record<string, number>)[key] = base[key] * (1 + customValue * scenarioProgress);
            }
          } else if (typeof multiplier === 'number') {
            (metrics as Record<string, number>)[key] = base[key] * (1 + (multiplier - 1) * scenarioProgress);
          }
        }
      }

      for (const mitigationId of mitigations) {
        const mitigation = MITIGATION_DELTAS[mitigationId];
        if (!mitigation || !mitigation.affectedServices.includes(service)) continue;

        const mitigationProgress = calculateMitigationProgress(t, mitigation, mitigationApplicationTime);
        if (mitigationProgress <= 0) continue;

        for (const key of Object.keys(base) as (keyof ServiceMetrics)[]) {
          const multiplier = mitigation.effectMultipliers[key];
          const customCurve = mitigation.customCurves?.[key];
          if (customCurve) {
            const customValue = customCurve(t, mitigationProgress);
            if (typeof customValue === 'number' && Number.isFinite(customValue)) {
              (metrics as Record<string, number>)[key] += base[key] * customValue * mitigationProgress;
            }
          } else if (typeof multiplier === 'number') {
            (metrics as Record<string, number>)[key] += base[key] * multiplier * mitigationProgress;
          }
        }
      }

      metrics.latencyP50 = clamp(metrics.latencyP50, 0, 100000);
      metrics.latencyP95 = clamp(metrics.latencyP95, 0, 100000);
      metrics.latencyP99 = clamp(metrics.latencyP99, 0, 100000);
      metrics.errorRate = clamp(metrics.errorRate, 0, 1);
      metrics.cpuUsage = clamp(metrics.cpuUsage, 0, 1);
      metrics.memoryUsage = clamp(metrics.memoryUsage, 0, 1);
      metrics.connectionPoolUsage = clamp(metrics.connectionPoolUsage, 0, 1);
      metrics.qps = clamp(metrics.qps, 0, 100000);

      const point: MetricPoint = {
        timestamp: t,
        p50: metrics.latencyP50,
        p95: metrics.latencyP95,
        p99: metrics.latencyP99,
        errorRate: metrics.errorRate * 100,
        qps: metrics.qps,
        cpuPercent: metrics.cpuUsage * 100,
        memoryPercent: metrics.memoryUsage * 100,
        connectionPoolUsed: Math.round(metrics.connectionPoolUsage * 100),
        connectionPoolMax: 100,
      };

      series.latency.push(point);
      series.errors.push(point);
      series.saturation.push(point);
      series.traffic.push(point);
    }

    result[service] = series;
  }

  return result;
}

export const generateTelemetry = generateTelemetryCurves;
export default generateTelemetryCurves;