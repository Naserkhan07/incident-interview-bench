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
        { level: 'INFO', pattern: 'worker started for sync batch #', frequency: 5 },
        { level: 'WARN', pattern: 'connection checkout took >5s', frequency: 12 },
        { level: 'ERROR', pattern: 'context deadline exceeded while waiting for query ack', frequency: 45 },
        { level: 'ERROR', pattern: 'leaking goroutine: db handle not returned to pool', frequency: 120 },
      ],
      'checkout-svc': [
        { level: 'INFO', pattern: 'checkout request received', frequency: 100 },
        { level: 'WARN', pattern: 'upstream postgres timeout', frequency: 30 },
        { level: 'ERROR', pattern: '503 Service Unavailable', frequency: 150 },
        { level: 'ERROR', pattern: 'connection pool exhausted', frequency: 200 },
      ],
      'postgres-primary': [
        { level: 'INFO', pattern: 'new connection established', frequency: 200 },
        { level: 'WARN', pattern: 'idle in transaction connection detected', frequency: 194 },
        { level: 'ERROR', pattern: 'remaining connection slots are reserved', frequency: 5 },
        { level: 'FATAL', pattern: 'sorry, too many clients already', frequency: 12 },
      ],
      'payment-gateway': [
        { level: 'INFO', pattern: 'payment request received', frequency: 80 },
        { level: 'WARN', pattern: 'checkout-svc response slow', frequency: 25 },
        { level: 'ERROR', pattern: 'upstream timeout calling checkout-svc', frequency: 40 },
      ],
      'redis-catalog': [
        { level: 'INFO', pattern: 'cache hit', frequency: 500 },
        { level: 'INFO', pattern: 'cache miss', frequency: 30 },
      ],
    },
    alerts: [
      {
        id: 'alert-checkout-p99-high',
        name: 'CheckoutServiceP99High',
        severity: 'CRITICAL',
        service: 'checkout-svc',
        message: 'Checkout service P99 latency exceeds 8s threshold',
        firedAt: 0,
        acknowledged: false,
        runbookUrl: 'https://runbooks.example.com/checkout-p99-high',
      },
      {
        id: 'alert-postgres-connections',
        name: 'PostgresConnectionsCritical',
        severity: 'CRITICAL',
        service: 'postgres-primary',
        message: 'PostgreSQL connection pool at 100% utilization (200/200)',
        firedAt: -200,
        acknowledged: false,
        runbookUrl: 'https://runbooks.example.com/postgres-connections',
      },
      {
        id: 'alert-analytics-errors',
        name: 'AnalyticsSyncErrors',
        severity: 'WARNING',
        service: 'analytics-sync',
        message: 'Analytics sync worker error rate elevated',
        firedAt: -300,
        acknowledged: false,
        runbookUrl: 'https://runbooks.example.com/analytics-errors',
      },
    ],
  },
  {
    id: 'scenario-cache-stampede',
    name: 'Flash Sale: Redis Cache Stampede',
    description:
      'A flash sale event caused a cache stampede on redis-catalog when a popular product key expired simultaneously. Thousands of requests hit PostgreSQL directly, causing CPU saturation and query backlog.',
    tags: ['cache', 'redis', 'stampede', 'postgresql', 'scaling'],
    severity: 'SEV-2',
    initialTimeOffsetSeconds: 120,
    services: [
      {
        id: 'catalog-svc',
        name: 'Catalog Service',
        type: 'api',
        namespace: 'prod',
        replicas: 8,
        healthyReplicas: 8,
        cpuLimit: '1000m',
        memoryLimit: '1Gi',
        dependencies: ['redis-catalog', 'postgres-primary'],
        healthEndpoint: '/healthz',
        labels: { app: 'catalog-svc', tier: 'frontend' },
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
          memoryUsedPercent: 88,
          connectedClients: 450,
          keyspaceHitsPercent: 40,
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
          currentConnections: 195,
          idleInTransaction: 10,
          activeQueries: 185,
          cpuPercent: 92,
          memoryPercent: 70,
          iopsUtilization: 85,
        },
      },
    ],
    initialTelemetry: {
      timestamp: 120,
      latency: {
        p50: 3200,
        p95: 8500,
        p99: 14000,
        unit: 'ms',
      },
      errorRate: {
        total: 22.5,
        http5xx: 22.0,
        http4xx: 0.5,
        dropped: 5,
        unit: '%',
      },
      saturation: {
        cpu: 92,
        memory: 70,
        connectionPool: 97,
        diskIO: 85,
        network: 60,
        unit: '%',
      },
      traffic: {
        qps: 4500,
        rps: 3800,
        unit: 'req/s',
      },
      serviceMetrics: {
        'catalog-svc': {
          latencyP99: 14000,
          errorRate: 22.5,
          cpuPercent: 75,
          memoryPercent: 50,
          replicaCount: 8,
        },
        'redis-catalog': {
          latencyP99: 50,
          errorRate: 5.0,
          cpuPercent: 88,
          memoryPercent: 88,
          replicaCount: 1,
        },
        'postgres-primary': {
          latencyP99: 8500,
          errorRate: 15.0,
          cpuPercent: 92,
          memoryPercent: 70,
          replicaCount: 1,
        },
      },
    },
    groundTruth: {
      rootCause:
        'A flash sale caused the "product:flash-sale-42" cache key in redis-catalog to expire while under heavy load. Thousands of concurrent requests missed the cache simultaneously and struck PostgreSQL directly, exhausting connections and saturating CPU.',
      contributingFactors: [
        'No cache key staggering or probabilistic early recomputation',
        'Single Redis replica with no read replicas for hot keys',
        'Catalog service lacks circuit breaker for database fallback',
        'PostgreSQL connection pool shared with other services',
      ],
      timeline: [
        { time: -600, event: 'Flash sale begins; traffic increases 5x' },
        { time: -120, event: 'Cache key product:flash-sale-42 expires (TTL reached)' },
        { time: -60, event: 'Cache stampede begins; PostgreSQL connections spike' },
        { time: 0, event: 'PagerDuty alert fires: PostgresCpuHigh' },
        { time: 120, event: 'Candidate begins investigation (simulation start)' },
      ],
      evidence: [
        'Redis keyspace hits dropped from 94% to 40%',
        'PostgreSQL pg_stat_activity shows 185 active queries on catalog table',
        'Redis memory usage at 88% with 450 connected clients',
        'Catalog service CPU high but not saturated - bottleneck is database',
      ],
    },
    telemetryCurves: {
      latency: {
        baseP50: 40,
        baseP95: 90,
        baseP99: 150,
        failureFunction: (t: number) => {
          if (t < -120) return 0;
          const stampede = Math.min(1, (t + 120) / 60);
          return 14000 * stampede;
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -13850 * (1 - Math.exp(-elapsed / 20));
        },
      },
      errorRate: {
        base: 0.2,
        failureFunction: (t: number) => {
          if (t < -60) return 0;
          return 22 * Math.min(1, (t + 60) / 60);
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -22 * (1 - Math.exp(-elapsed / 15));
        },
      },
      saturation: {
        connectionPool: {
          base: 30,
          failureFunction: (t: number) => {
            if (t < -60) return 0;
            return Math.min(67, (t + 60) / 3);
          },
          recoveryFunction: (t: number, mitigationTime: number) => {
            const elapsed = t - mitigationTime;
            if (elapsed < 0) return 0;
            return -67 * (1 - Math.exp(-elapsed / 25));
          },
        },
      },
      traffic: {
        baseQps: 900,
        failureFunction: (t: number) => {
          if (t < -600) return 0;
          return 3600 * Math.min(1, (t + 600) / 300);
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -3600 * (1 - Math.exp(-elapsed / 30));
        },
      },
    },
    logPatterns: {
      'catalog-svc': [
        { level: 'INFO', pattern: 'catalog request received', frequency: 500 },
        { level: 'WARN', pattern: 'cache miss for product:flash-sale-42', frequency: 2000 },
        { level: 'ERROR', pattern: 'database connection timeout', frequency: 500 },
        { level: 'ERROR', pattern: '503 Service Unavailable', frequency: 300 },
      ],
      'redis-catalog': [
        { level: 'INFO', pattern: 'key expired: product:flash-sale-42', frequency: 1 },
        { level: 'WARN', pattern: 'memory usage high', frequency: 50 },
        { level: 'ERROR', pattern: 'OOM command not allowed when memory used', frequency: 10 },
      ],
      'postgres-primary': [
        { level: 'INFO', pattern: 'new connection established', frequency: 195 },
        { level: 'WARN', pattern: 'long running query >5s', frequency: 185 },
        { level: 'ERROR', pattern: 'sorry, too many clients already', frequency: 400 },
      ],
    },
    alerts: [
      {
        id: 'alert-postgres-cpu',
        name: 'PostgresCpuHigh',
        severity: 'CRITICAL',
        service: 'postgres-primary',
        message: 'PostgreSQL CPU usage exceeds 90%',
        firedAt: 0,
        acknowledged: false,
        runbookUrl: 'https://runbooks.example.com/postgres-cpu-high',
      },
      {
        id: 'alert-redis-memory',
        name: 'RedisMemoryHigh',
        severity: 'WARNING',
        service: 'redis-catalog',
        message: 'Redis memory usage exceeds 85%',
        firedAt: -60,
        acknowledged: false,
        runbookUrl: 'https://runbooks.example.com/redis-memory-high',
      },
    ],
  },
];