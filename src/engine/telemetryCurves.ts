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
    latencyP95: 5