import type { ScenarioId, MitigationId, TelemetrySeries, MetricPoint } from '../types/incident';

export interface ServiceMetrics {
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  errorRate: number;
  cpuUsage: number;
  memoryUsage: number;
  connectionPoolUsage: number;
  qps: number;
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

export function buildTelemetrySeries(
  _scenarioId?: ScenarioId,
  currentTime: number = 200
): TelemetrySeries {
  const points: MetricPoint[] = [];
  const count = Math.min(NUM_SAMPLES, Math.max(1, Math.floor(currentTime / SAMPLE_INTERVAL_SECONDS) + 1));
  for (let i = 0; i < count; i++) {
    const t = i * SAMPLE_INTERVAL_SECONDS;
    const isDegraded = t >= 150;
    points.push({
      timestamp: t,
      p50: isDegraded ? 1850 : 45,
      p95: isDegraded ? 6400 : 120,
      p99: isDegraded ? 8450 : 150,
      errorRate: isDegraded ? 38.2 : 0.1,
      qps: isDegraded ? 1200 : 2500,
      cpuPercent: isDegraded ? 45 : 22,
      memoryPercent: isDegraded ? 62 : 45,
      connectionPoolUsed: isDegraded ? 200 : 60,
      connectionPoolMax: 200,
    });
  }
  return {
    latency: points,
    errors: points,
    saturation: points,
    traffic: points,
  };
}

export function getCurrentMetrics(
  _scenarioId?: ScenarioId,
  currentTime: number = 200
): Map<string, ServiceMetrics & { connectionPoolTotal?: number }> {
  const map = new Map<string, ServiceMetrics & { connectionPoolTotal?: number }>();
  const degraded = currentTime >= 150;
  for (const [id, base] of Object.entries(BASELINE_METRICS)) {
    map.set(id, {
      ...base,
      latencyP99: id === 'checkout-svc' && degraded ? 8450 : base.latencyP99,
      errorRate: id === 'checkout-svc' && degraded ? 0.382 : base.errorRate,
      connectionPoolUsage: id === 'postgres-primary' && degraded ? 1.0 : base.connectionPoolUsage,
      connectionPoolTotal: 200,
    });
  }
  return map;
}

export function getServiceMetricsAtTime(
  scenarioId: ScenarioId,
  currentTime: number,
  serviceId: string
): ServiceMetrics {
  return (
    getCurrentMetrics(scenarioId, currentTime).get(serviceId) ?? BASELINE_METRICS['checkout-svc']
  );
}

export function estimateRecoveryTime(_mitigationId: MitigationId): number {
  return 30;
}

export function assessMitigationRisk(
  mitigationId: string
): { level: 'low' | 'medium' | 'high' | 'critical'; reason: string } {
  if (mitigationId.includes('restart-db') || mitigationId.includes('scaleup-checkout')) {
    return { level: 'critical', reason: 'High blast radius under pool saturation' };
  }
  return { level: 'low', reason: 'Safe targeted containment' };
}