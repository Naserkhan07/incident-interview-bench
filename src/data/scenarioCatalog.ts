import type { LogEntry, MitigationAction } from '../types/incident';

export type ScenarioId = string;

export type ScenarioSeverity = 'SEV-1' | 'SEV-2' | 'SEV-3';

export interface Service {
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
  labels: Record<string, string>;
  metadata?: Record<string, unknown>;
}

interface LatencySnapshot {
  p50: number;
  p95: number;
  p99: number;
  unit: string;
}

interface ErrorRateSnapshot {
  total: number;
  http5xx: number;
  http4xx: number;
  dropped: number;
  unit: string;
}

interface SaturationSnapshot {
  cpu: number;
  memory: number;
  connectionPool: number;
  diskIO: number;
  network: number;
  unit: string;
}

interface TrafficSnapshot {
  qps: number;
  rps: number;
  unit: string;
}

interface ServiceMetrics {
  latencyP99: number;
  errorRate: number;
  cpuPercent: number;
  memoryPercent: number;
  replicaCount: number;
}

interface TelemetrySnapshot {
  timestamp: number;
  latency: LatencySnapshot;
  errorRate: ErrorRateSnapshot;
  saturation: SaturationSnapshot;
  traffic: TrafficSnapshot;
  serviceMetrics: Record<string, ServiceMetrics>;
}

interface LogPattern {
  level: 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
  pattern: string;
  frequency: number;
}

interface Alert {
  id: string;
  name: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  service: string;
  message: string;
  firedAt: number;
  acknowledged: boolean;
  runbookUrl: string;
}

interface GroundTruth {
  rootCause: string;
  contributingFactors: string[];
  timeline: { time: number; event: string }[];
  evidence: string[];
}

interface LatencyCurve {
  baseP50: number;
  baseP95: number;
  baseP99: number;
  failureFunction: (t: number) => number;
  recoveryFunction: (t: number, mitigationTime: number) => number;
}

interface ErrorRateCurve {
  base: number;
  failureFunction: (t: number) => number;
  recoveryFunction: (t: number, mitigationTime: number) => number;
}

interface ConnectionPoolCurve {
  base: number;
  failureFunction: (t: number) => number;
  recoveryFunction: (t: number, mitigationTime: number) => number;
}

interface SaturationCurves {
  connectionPool: ConnectionPoolCurve;
}

interface TrafficCurve {
  baseQps: number;
  failureFunction: (t: number) => number;
  recoveryFunction: (t: number, mitigationTime: number) => number;
}

interface TelemetryCurves {
  latency: LatencyCurve;
  errorRate: ErrorRateCurve;
  saturation: SaturationCurves;
  traffic: TrafficCurve;
}

interface LogPatterns {
  [serviceId: string]: LogPattern[];
}

export interface Scenario {
  id: ScenarioId;
  name: string;
  description: string;
  tags: string[];
  severity: ScenarioSeverity;
  initialTimeOffsetSeconds: number;
  services: Service[];
  initialTelemetry: TelemetrySnapshot;
  groundTruth: GroundTruth;
  telemetryCurves: TelemetryCurves;
  logPatterns: LogPatterns;
  alerts: Alert[];
}

export const DEFAULT_SCENARIO_ID = 'scenario-db-pool-exhaustion';

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'scenario-db-pool-exhaustion',
    name: 'Black Friday Checkout: Connection Pool Exhaustion',
    description:
      'Deployment v2.4.1 of analytics-sync introduced unclosed read-only DB handles in a goroutine leak, exhausting the PostgreSQL connection pool (200/200). Checkout service P99 latency spikes to 12s with 38% 503 errors.',
    tags: ['database', 'connection-pool', 'golang', 'kubernetes', 'postgresql'],
    severity: 'SEV-1',
    initialTimeOffsetSeconds: 200,
    services: [
      {
        id: 'checkout-svc',
        name: 'Checkout Service',
        type: 'api',
        namespace: 'prod',
        replicas: 10,
        healthyReplicas: 10,
        cpuLimit: '2000m',
        memoryLimit: '2Gi',
        dependencies: ['postgres-primary', 'redis-catalog'],
        healthEndpoint: '/healthz',
        labels: { app: 'checkout-svc', tier: 'frontend' },
      },
      {
        id: 'analytics-sync',
        name: 'Analytics Sync Worker',
        type: 'worker',
        namespace: 'prod',
        replicas: 3,
        healthyReplicas: 3,
        cpuLimit: '500m',
        memoryLimit: '1Gi',
        dependencies: ['postgres-primary'],
        labels: { app: 'analytics-sync', tier: 'background' },
      },
      {
        id: 'payment-gateway',
        name: 'Payment Gateway',
        type: 'api',
        namespace: 'prod',
        replicas: 6,
        healthyReplicas: 6,
        cpuLimit: '1000m',
        memoryLimit: '1Gi',
        dependencies: ['postgres-primary', 'kafka-cluster'],
        healthEndpoint: '/healthz',
        labels: { app: 'payment-gateway', tier: 'frontend' },
      },
      {
        id: 'postgres-primary',
        name: 'PostgreSQL Primary',
        type: 'database',
        namespace: 'prod',
        replicas: 1,
        healthyReplicas: 1,
        cpuLimit: '4000m',
        memoryLimit: '16Gi',
        dependencies: [],
        labels: { app: 'postgres', role: 'primary' },
        metadata: {
          maxConnections: 200,
          currentConnections: 200,
          idleInTransaction: 194,
          activeQueries: 6,
          cpuPercent: 15,
          memoryPercent: 45,
          iopsUtilization: 30,
        },
      },
      {
        id: 'redis-catalog',
        name: 'Redis Catalog Cache',
        type: 'cache',
        namespace: 'prod',
        replicas: 1,
        healthyReplicas: 1,
        cpuLimit: '2000m',
        memoryLimit: '8Gi',
        dependencies: [],
        labels: { app: 'redis', role: 'master' },
        metadata: {
          memoryUsedPercent: 65,
          connectedClients: 42,
          keyspaceHitsPercent: 94,
        },
      },
    ],
    initialTelemetry: {
      timestamp: 200,
      latency: {
        p50: 8450,
        p95: 11200,
        p99: 12100,
        unit: 'ms',
      },
      errorRate: {
        total: 38.2,
        http5xx: 38.2,
        http4xx: 0.8,
        dropped: 0,
        unit: '%',
      },
      saturation: {
        cpu: 15,
        memory: 45,
        connectionPool: 100,
        diskIO: 30,
        network: 25,
        unit: '%',
      },
      traffic: {
        qps: 1200,
        rps: 1150,
        unit: 'req/s',
      },
      serviceMetrics: {
        'checkout-svc': {
          latencyP99: 12100,
          errorRate: 38.2,
          cpuPercent: 45,
          memoryPercent: 35,
          replicaCount: 10,
        },
        'analytics-sync': {
          latencyP99: 0,
          errorRate: 0,
          cpuPercent: 8,
          memoryPercent: 12,
          replicaCount: 3,
        },
        'payment-gateway': {
          latencyP99: 2100,
          errorRate: 2.1,
          cpuPercent: 22,
          memoryPercent: 28,
          replicaCount: 6,
        },
        'postgres-primary': {
          latencyP99: 5,
          errorRate: 0,
          cpuPercent: 15,
          memoryPercent: 45,
          replicaCount: 1,
        },
        'redis-catalog': {
          latencyP99: 2,
          errorRate: 0,
          cpuPercent: 12,
          memoryPercent: 65,
          replicaCount: 1,
        },
      },
    },
    groundTruth: {
      rootCause:
        'Deployment v2.4.1 of analytics-sync (deployed at T-18m) introduced a goroutine leak where read-only database handles are acquired from the shared pool but never returned due to a context deadline exceeded error path. Each leaked goroutine holds a connection indefinitely, exhausting the 200-connection pool within 3 minutes.',
      contributingFactors: [
        'No connection pool monitoring/alerting on idle-in-transaction count',
        'analytics-sync shares the same PostgreSQL pool as checkout-svc (no isolation)',
        'Deployment lacked canary analysis for connection pool impact',
        'Goroutine leak only manifests under load (batch sync every 30s)',
      ],
      timeline: [
        { time: -1080, event: 'analytics-sync v2.4.1 deployed to prod (3 replicas)' },
        { time: -900, event: 'First sync batch runs; 2 connections leaked per batch per replica' },
        { time: -300, event: 'Connection pool reaches 150/200; checkout latency begins climbing' },
        { time: -200, event: 'Pool hits 200/200; checkout-svc P99 exceeds 8s; 503 errors spike' },
        { time: 0, event: 'PagerDuty alert fires: CheckoutServiceP99High' },
        { time: 200, event: 'Candidate begins investigation (simulation start)' },
      ],
      evidence: [
        'kubectl logs analytics-sync shows "context deadline exceeded while waiting for query ack; leaking goroutine"',
        'psql pg_stat_activity shows 194 "idle in transaction" connections',
        'Deployment timestamp (T-18m) correlates with connection growth curve',
        'analytics-sync CPU is low (45m) but connection count grows linearly',
        'postgres-primary CPU only 15% - not a query performance issue',
      ],
    },
    telemetryCurves: {
      latency: {
        baseP50: 45,
        baseP95: 85,
        baseP99: 120,
        failureFunction: (t: number) => {
          if (t < -300) return 0;
          const poolPressure = Math.min(1, (t + 300) / 100);
          return 12000 * poolPressure * poolPressure;
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -11900 * (1 - Math.exp(-elapsed / 15));
        },
      },
      errorRate: {
        base: 0.1,
        failureFunction: (t: number) => {
          if (t < -200) return 0;
          const poolPressure = Math.min(1, (t + 200) / 100);
          return 38 * poolPressure;
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -38 * (1 - Math.exp(-elapsed / 10));
        },
      },
      saturation: {
        connectionPool: {
          base: 40,
          failureFunction: (t: number) => {
            if (t < -900) return 0;
            return Math.min(60, (t + 900) / 15);
          },
          recoveryFunction: (t: number, mitigationTime: number) => {
            const elapsed = t - mitigationTime;
            if (elapsed < 0) return 0;
            return -60 * (1 - Math.exp(-elapsed / 20));
          },
        },
      },
      traffic: {
        baseQps: 2500,
        failureFunction: (t: number) => {
          if (t < -200) return 0;
          return -1300 * Math.min(1, (t + 200) / 100);
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return 1300 * (1 - Math.exp(-elapsed / 12));
        },
      },
    },
    logPatterns: {
      'analytics-sync': [
        { level: 'INFO', pattern: 'worker started for sync batch #\\d+', frequency: 30 },
        { level: 'DEBUG', pattern: 'acquired db handle from shared pool \\(pool_idle: 0, active: \\d+\\)', frequency: 30 },
        { level: 'WARN', pattern: 'context deadline exceeded while waiting for query ack; leaking goroutine', frequency: 30 },
        { level: 'DEBUG', pattern: 'releasing db handle back to pool', frequency: 0 },
      ],
      'checkout-svc': [
        { level: 'ERROR', pattern: 'timeout waiting for database connection pool slot after 10000ms', frequency: 50 },
        { level: 'WARN', pattern: 'HTTP 503 returned for /api/checkout', frequency: 50 },
        { level: 'INFO', pattern: 'healthz check failed: database connection unavailable', frequency: 10 },
      ],
      'postgres-primary': [
        { level: 'WARN', pattern: 'remaining connection slots reserved for non-replication superuser connections', frequency: 5 },
        { level: 'INFO', pattern: 'idle in transaction timeout triggered for pid \\d+', frequency: 0 },
      ],
    },
    alerts: [
      {
        id: 'alert-checkout-p99',
        name: 'CheckoutServiceP99High',
        severity: 'CRITICAL',
        service: 'checkout-svc',
        message: 'Checkout Service P99 latency > 8000ms for 2m',
        firedAt: 0,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/checkout-p99-high',
      },
      {
        id: 'alert-db-pool-exhausted',
        name: 'PostgresConnectionPoolExhausted',
        severity: 'CRITICAL',
        service: 'postgres-primary',
        message: 'PostgreSQL connection pool at 200/200 (100%)',
        firedAt: 30,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/pg-pool-exhausted',
      },
    ],
  },
  {
    id: 'scenario-kafka-rebalance',
    name: 'Payment Pipeline: Cascading Kafka Rebalance Storm',
    description:
      'Long GC pause on pay-worker-03 exceeded max.poll.interval.ms (300s), triggering infinite group rebalance loop. Consumer lag surges to 450k with zero throughput on payment webhooks.',
    tags: ['kafka', 'consumer-group', 'gc-pause', 'rebalance', 'java'],
    severity: 'SEV-1',
    initialTimeOffsetSeconds: 180,
    services: [
      {
        id: 'payment-gateway',
        name: 'Payment Gateway',
        type: 'api',
        namespace: 'prod',
        replicas: 6,
        healthyReplicas: 6,
        cpuLimit: '1000m',
        memoryLimit: '1Gi',
        dependencies: ['kafka-cluster', 'postgres-primary'],
        healthEndpoint: '/healthz',
        labels: { app: 'payment-gateway', tier: 'frontend' },
      },
      {
        id: 'pay-worker',
        name: 'Payment Worker Consumer Group',
        type: 'worker',
        namespace: 'prod',
        replicas: 8,
        healthyReplicas: 7,
        cpuLimit: '2000m',
        memoryLimit: '4Gi',
        dependencies: ['kafka-cluster', 'postgres-primary'],
        labels: { app: 'pay-worker', tier: 'background', consumerGroup: 'payment-processor' },
        metadata: {
          consumerGroup: 'payment-processor',
          avgPollIntervalMs: 250,
          maxPollIntervalMs: 300000,
          currentLag: 450000,
        },
      },
      {
        id: 'kafka-cluster',
        name: 'Kafka Cluster',
        type: 'queue',
        namespace: 'prod',
        replicas: 5,
        healthyReplicas: 5,
        cpuLimit: '4000m',
        memoryLimit: '16Gi',
        dependencies: [],
        labels: { app: 'kafka', tier: 'infrastructure' },
        metadata: {
          underReplicatedPartitions: 12,
          offlinePartitions: 0,
          isrShrinksPerMin: 45,
        },
      },
      {
        id: 'postgres-primary',
        name: 'PostgreSQL Primary',
        type: 'database',
        namespace: 'prod',
        replicas: 1,
        healthyReplicas: 1,
        cpuLimit: '4000m',
        memoryLimit: '16Gi',
        dependencies: [],
        labels: { app: 'postgres', role: 'primary' },
        metadata: {
          maxConnections: 200,
          currentConnections: 180,
          idleInTransaction: 12,
          activeQueries: 45,
          cpuPercent: 35,
          memoryPercent: 55,
          iopsUtilization: 40,
        },
      },
    ],
    initialTelemetry: {
      timestamp: 180,
      latency: {
        p50: 3500,
        p95: 8500,
        p99: 15000,
        unit: 'ms',
      },
      errorRate: {
        total: 15.5,
        http5xx: 12.0,
        http4xx: 3.5,
        dropped: 0,
        unit: '%',
      },
      saturation: {
        cpu: 65,
        memory: 70,
        connectionPool: 90,
        diskIO: 40,
        network: 85,
        unit: '%',
      },
      traffic: {
        qps: 800,
        rps: 750,
        unit: 'req/s',
      },
      serviceMetrics: {
        'payment-gateway': {
          latencyP99: 15000,
          errorRate: 12.0,
          cpuPercent: 55,
          memoryPercent: 60,
          replicaCount: 6,
        },
        'pay-worker': {
          latencyP99: 0,
          errorRate: 0,
          cpuPercent: 92,
          memoryPercent: 88,
          replicaCount: 8,
        },
        'kafka-cluster': {
          latencyP99: 500,
          errorRate: 0,
          cpuPercent: 45,
          memoryPercent: 55,
          replicaCount: 3,
        },
        'postgres-primary': {
          latencyP99: 15,
          errorRate: 0,
          cpuPercent: 22,
          memoryPercent: 40,
          replicaCount: 1,
        },
      },
    },
    groundTruth: {
      rootCause:
        'pay-worker-03 experienced a 340s Full GC pause exceeding max.poll.interval.ms (300s), triggering a consumer rebalance storm.',
      contributingFactors: [
        'max.poll.interval.ms too low for 4G heap GC pauses',
        'No consumer lag or GC pause alerting',
      ],
      timeline: [
        { time: -180, event: 'Full GC pause starts on pay-worker-03' },
        { time: 0, event: 'PagerDuty alert: PaymentConsumerLagCritical' },
      ],
      evidence: ['kubectl logs pay-worker-03 shows Full GC pause'],
    },
    telemetryCurves: {
      latency: {
        baseP50: 85,
        baseP95: 180,
        baseP99: 350,
        failureFunction: (t: number) => (t < -120 ? 0 : 12000),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -11500),
      },
      errorRate: {
        base: 0.05,
        failureFunction: (t: number) => (t < -90 ? 0 : 65),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -64.9),
      },
      saturation: {
        connectionPool: {
          base: 25,
          failureFunction: (t: number) => (t < -90 ? 0 : 10),
          recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -10),
        },
      },
      traffic: {
        baseQps: 3000,
        failureFunction: (t: number) => (t < -90 ? 0 : -2700),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : 2700),
      },
    },
    logPatterns: {
      'pay-worker': [
        { level: 'WARN', pattern: 'Revoking previously assigned partitions', frequency: 30 },
      ],
    },
    alerts: [
      {
        id: 'alert-consumer-lag',
        name: 'PaymentConsumerLagCritical',
        severity: 'CRITICAL',
        service: 'pay-worker',
        message: 'Consumer group payment-processor lag > 100,000 messages',
        firedAt: 0,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/kafka-consumer-lag',
      },
    ],
  },
  {
    id: 'scenario-cache-stampede',
    name: 'Product Catalog: Redis Cache Stampede',
    description:
      'TTL expiration on hot key category:electronics triggered a thundering herd against PostgreSQL.',
    tags: ['redis', 'cache-stampede'],
    severity: 'SEV-1',
    initialTimeOffsetSeconds: 120,
    services: [
      {
        id: 'redis-catalog',
        name: 'Redis Catalog Cache',
        type: 'cache',
        namespace: 'prod',
        replicas: 1,
        healthyReplicas: 1,
        cpuLimit: '4000m',
        memoryLimit: '16Gi',
        dependencies: [],
        labels: { app: 'redis', role: 'master' },
      },
    ],
    initialTelemetry: {
      timestamp: 120,
      latency: { p50: 1800, p95: 3500, p99: 4200, unit: 'ms' },
      errorRate: { total: 18.5, http5xx: 18.5, http4xx: 0.3, dropped: 0, unit: '%' },
      saturation: { cpu: 95, memory: 78, connectionPool: 97, diskIO: 100, network: 65, unit: '%' },
      traffic: { qps: 8500, rps: 6900, unit: 'req/s' },
      serviceMetrics: {
        'redis-catalog': { latencyP99: 150, errorRate: 0, cpuPercent: 100, memoryPercent: 78, replicaCount: 1 },
      },
    },
    groundTruth: {
      rootCause: 'category:electronics TTL expired without mutex locking or stale-while-revalidate.',
      contributingFactors: ['Flash sale traffic 3.4x baseline'],
      timeline: [{ time: -120, event: 'category:electronics TTL expired' }],
      evidence: ['Redis keyspace hit rate dropped to 12%'],
    },
    telemetryCurves: {
      latency: {
        baseP50: 45,
        baseP95: 85,
        baseP99: 120,
        failureFunction: (t: number) => (t < -120 ? 0 : 4100),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -4000),
      },
      errorRate: {
        base: 0.1,
        failureFunction: (t: number) => (t < -90 ? 0 : 18.5),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -18.4),
      },
      saturation: {
        connectionPool: {
          base: 40,
          failureFunction: (t: number) => (t < -90 ? 0 : 57),
          recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -57),
        },
      },
      traffic: {
        baseQps: 2500,
        failureFunction: (t: number) => (t < -300 ? 0 : 6000),
        recoveryFunction: (t: number, mitigationTime: number) => (t < mitigationTime ? 0 : -6000),
      },
    },
    logPatterns: {
      'redis-catalog': [
        { level: 'INFO', pattern: 'DEL category:electronics', frequency: 1 },
      ],
    },
    alerts: [
      {
        id: 'alert-redis-cpu',
        name: 'RedisCPUHigh',
        severity: 'CRITICAL',
        service: 'redis-catalog',
        message: 'Redis CPU utilization > 90%',
        firedAt: 30,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/redis-cpu-high',
      },
    ],
  },
] as const;

export const SCENARIO_CATALOG = SCENARIOS;
export function getScenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}