import type { Scenario, MitigationAction, Service, TelemetrySnapshot, LogEntry, Alert } from '../types/incident';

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
          topics: ['payment.events', 'payment.webhooks', 'payment.refunds'],
          maxPollIntervalMs: 300000,
          sessionTimeoutMs: 45000,
        },
      },
      {
        id: 'kafka-cluster',
        name: 'Kafka Cluster',
        type: 'message-queue',
        namespace: 'prod',
        replicas: 3,
        healthyReplicas: 3,
        cpuLimit: '4000m',
        memoryLimit: '32Gi',
        dependencies: [],
        labels: { app: 'kafka', role: 'broker' },
        metadata: {
          brokerCount: 3,
          partitionCount: 48,
          replicationFactor: 3,
          consumerGroups: 12,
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
      },
    ],
    initialTelemetry: {
      timestamp: 180,
      latency: {
        p50: 15000,
        p95: 45000,
        p99: 120000,
        unit: 'ms',
      },
      errorRate: {
        total: 65.4,
        http5xx: 65.4,
        http4xx: 0.2,
        dropped: 0,
        unit: '%',
      },
      saturation: {
        cpu: 85,
        memory: 72,
        connectionPool: 35,
        diskIO: 90,
        network: 40,
        unit: '%',
      },
      traffic: {
        qps: 850,
        rps: 295,
        unit: 'req/s',
      },
      serviceMetrics: {
        'payment-gateway': {
          latencyP99: 120000,
          errorRate: 65.4,
          cpuPercent: 78,
          memoryPercent: 65,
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
        'pay-worker-03 experienced a 340s Full GC pause (heap 3.8G/4G) exceeding max.poll.interval.ms (300s). The consumer was evicted from the group, triggering a rebalance. During rebalance, other workers revoke partitions and re-join, but pay-worker-03 repeatedly rejoins and immediately triggers another GC pause, creating an infinite rebalance storm. Consumer lag grows at 2,500 msg/s per partition.',
      contributingFactors: [
        'max.poll.interval.ms (300s) too low for JVM heap size (4G) and allocation rate',
        'No GC pause monitoring or alerting on consumer workers',
        'All 8 workers in single consumer group - no partition isolation',
        'Payment webhook timeout (30s) much shorter than rebalance duration',
        'No dead letter queue for failed webhook deliveries',
      ],
      timeline: [
        { time: -3600, event: 'pay-worker-03 heap pressure begins; allocation rate increases' },
        { time: -180, event: 'Full GC pause starts on pay-worker-03 (340s duration)' },
        { time: -120, event: 'pay-worker-03 evicted from consumer group; rebalance triggered' },
        { time: -90, event: 'First rebalance completes; pay-worker-03 rejoins; lag at 150k' },
        { time: -60, event: 'Second GC pause on pay-worker-03; second rebalance triggered' },
        { time: -30, event: 'Rebalance storm established; lag accelerating at 2.5k msg/s/partition' },
        { time: 0, event: 'PagerDuty alert: PaymentConsumerLagCritical (lag > 100k)' },
        { time: 180, event: 'Candidate begins investigation (simulation start)' },
      ],
      evidence: [
        'kubectl logs pay-worker-03 shows "Full GC (Allocation Failure) 340.2s"',
        'Kafka consumer group describe shows pay-worker-03 repeatedly joining/leaving',
        'Consumer lag metric shows sawtooth pattern matching rebalance cycles',
        'Other pay-worker pods show "Revoking previously assigned partitions" logs',
        'JVM metrics: heap 3.8G/4G, GC count spikes every 300s',
      ],
    },
    telemetryCurves: {
      latency: {
        baseP50: 85,
        baseP95: 180,
        baseP99: 350,
        failureFunction: (t: number) => {
          if (t < -120) return 0;
          const rebalanceCycles = Math.floor((t + 120) / 30);
          return 120000 * (1 - Math.exp(-rebalanceCycles / 3));
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -119500 * (1 - Math.exp(-elapsed / 25));
        },
      },
      errorRate: {
        base: 0.05,
        failureFunction: (t: number) => {
          if (t < -90) return 0;
          return 65 * (1 - Math.exp(-(t + 90) / 60));
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -65 * (1 - Math.exp(-elapsed / 20));
        },
      },
      saturation: {
        connectionPool: {
          base: 25,
          failureFunction: (t: number) => {
            if (t < -90) return 0;
            return 10 * (1 - Math.exp(-(t + 90) / 120));
          },
          recoveryFunction: (t: number, mitigationTime: number) => {
            const elapsed = t - mitigationTime;
            if (elapsed < 0) return 0;
            return -10 * (1 - Math.exp(-elapsed / 30));
          },
        },
      },
      traffic: {
        baseQps: 3000,
        failureFunction: (t: number) => {
          if (t < -90) return 0;
          return -2700 * (1 - Math.exp(-(t + 90) / 45));
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return 2700 * (1 - Math.exp(-elapsed / 30));
        },
      },
    },
    logPatterns: {
      'pay-worker': [
        { level: 'INFO', pattern: 'Joined consumer group payment-processor, assigned partitions: \\[\\d+(,\\d+)*\\]', frequency: 30 },
        { level: 'WARN', pattern: 'Revoking previously assigned partitions: \\[\\d+(,\\d+)*\\]', frequency: 30 },
        { level: 'ERROR', pattern: 'Commit failed: The coordinator is not aware of this member', frequency: 30 },
        { level: 'INFO', pattern: '\\[GC.*Full GC \\(Allocation Failure\\) \\d+\\.\\ds\\]', frequency: 30 },
        { level: 'WARN', pattern: 'Poll interval exceeded: \\d+ms > max.poll.interval.ms=300000', frequency: 30 },
      ],
      'payment-gateway': [
        { level: 'ERROR', pattern: 'Webhook delivery timeout after 30000ms for payment_id=\\w+', frequency: 50 },
        { level: 'WARN', pattern: 'Circuit breaker OPEN for payment-webhook-client', frequency: 10 },
        { level: 'ERROR', pattern: 'Failed to publish payment.event: RequestTimedOut', frequency: 20 },
      ],
      'kafka-cluster': [
        { level: 'INFO', pattern: 'Preparing to rebalance group payment-processor in state PreparingRebalance', frequency: 30 },
        { level: 'INFO', pattern: 'Group payment-processor transition to CompletingRebalance', frequency: 30 },
        { level: 'WARN', pattern: 'Member pay-worker-03-\\w+ failed to send JoinGroup request', frequency: 30 },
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
      {
        id: 'alert-webhook-timeout',
        name: 'PaymentWebhookTimeoutRateHigh',
        severity: 'CRITICAL',
        service: 'payment-gateway',
        message: 'Payment webhook timeout rate > 50%',
        firedAt: 30,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/payment-webhook-timeouts',
      },
    ],
  },
  {
    id: 'scenario-cache-stampede',
    name: 'Product Catalog: Redis Cache Stampede',
    description:
      'Marketing flash-sale triggered TTL expiration on the hot category:electronics key without mutex locking. Redis CPU 100%, DB IOPS throttled at AWS volume limits, P99 latency 4,200ms.',
    tags: ['redis', 'cache-stampede', 'flash-sale', 'thundering-herd', 'aws'],
    severity: 'SEV-1',
    initialTimeOffsetSeconds: 120,
    services: [
      {
        id: 'api-gateway',
        name: 'API Gateway',
        type: 'api',
        namespace: 'prod',
        replicas: 12,
        healthyReplicas: 12,
        cpuLimit: '1000m',
        memoryLimit: '1Gi',
        dependencies: ['catalog-svc', 'redis-catalog'],
        healthEndpoint: '/healthz',
        labels: { app: 'api-gateway', tier: 'edge' },
      },
      {
        id: 'catalog-svc',
        name: 'Catalog Service',
        type: 'api',
        namespace: 'prod',
        replicas: 15,
        healthyReplicas: 15,
        cpuLimit: '1500m',
        memoryLimit: '2Gi',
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
        cpuLimit: '4000m',
        memoryLimit: '16Gi',
        dependencies: [],
        labels: { app: 'redis', role: 'master' },
        metadata: {
          memoryUsedPercent: 78,
          connectedClients: 180,
          keyspaceHitsPercent: 12,
          hotKeys: ['category:electronics', 'category:home', 'product:trending'],
        },
      },
      {
        id: 'postgres-primary',
        name: 'PostgreSQL Primary',
        type: 'database',
        namespace: 'prod',
        replicas: 1,
        healthyReplicas: 1,
        cpuLimit: '8000m',
        memoryLimit: '32Gi',
        dependencies: [],
        labels: { app: 'postgres', role: 'primary' },
        metadata: {
          maxConnections: 500,
          currentConnections: 485,
          idleInTransaction: 12,
          activeQueries: 473,
          cpuPercent: 95,
          memoryPercent: 78,
          iopsUtilization: 100,
          iopsLimit: 20000,
        },
      },
    ],
    initialTelemetry: {
      timestamp: 120,
      latency: {
        p50: 1800,
        p95: 3500,
        p99: 4200,
        unit: 'ms',
      },
      errorRate: {
        total: 18.5,
        http5xx: 18.5,
        http4xx: 0.3,
        dropped: 0,
        unit: '%',
      },
      saturation: {
        cpu: 95,
        memory: 78,
        connectionPool: 97,
        diskIO: 100,
        network: 65,
        unit: '%',
      },
      traffic: {
        qps: 8500,
        rps: 6900,
        unit: 'req/s',
      },
      serviceMetrics: {
        'api-gateway': {
          latencyP99: 4200,
          errorRate: 18.5,
          cpuPercent: 68,
          memoryPercent: 45,
          replicaCount: 12,
        },
        'catalog-svc': {
          latencyP99: 3800,
          errorRate: 15.2,
          cpuPercent: 82,
          memoryPercent: 55,
          replicaCount: 15,
        },
        'redis-catalog': {
          latencyP99: 150,
          errorRate: 0,
          cpuPercent: 100,
          memoryPercent: 78,
          replicaCount: 1,
        },
        'postgres-primary': {
          latencyP99: 2500,
          errorRate: 0,
          cpuPercent: 95,
          memoryPercent: 78,
          replicaCount: 1,
        },
      },
    },
    groundTruth: {
      rootCause:
        'Marketing launched a flash sale at T-5m without coordinating with engineering. The hot key category:electronics (TTL 300s) expired at T-2m. Without a mutex/stale-while-revalidate pattern, all 15 catalog-svc replicas simultaneously cache-missed and executed the expensive category query (JOIN across 4 tables, 2.5s each) against PostgreSQL. This created a thundering herd: 15 * (8500/15) = 8,500 concurrent queries, saturating DB IOPS (20k limit) and CPU.',
      contributingFactors: [
        'No stale-while-revalidate or mutex locking on hot cache keys',
        'Flash sale traffic (8.5k QPS) 3.4x normal baseline (2.5k QPS)',
        'Category query unoptimized: missing composite index, full table scans',
        'Redis single-threaded - CPU 100% on single core handling all cache misses',
        'No circuit breaker at API gateway to shed non-critical traffic',
        'PostgreSQL IOPS at AWS gp3 volume limit (20k) - cannot scale up',
      ],
      timeline: [
        { time: -300, event: 'Marketing flash sale goes live; traffic ramps from 2.5k to 8.5k QPS' },
        { time: -120, event: 'category:electronics TTL expires (300s TTL set at deploy)' },
        { time: -115, event: 'First cache miss triggers category query (2.5s); Redis CPU spikes' },
        { time: -110, event: 'All 15 catalog-svc replicas cache-miss simultaneously; 8.5k concurrent DB queries' },
        { time: -90, event: 'PostgreSQL IOPS hits 20k limit; query latency climbs to 2.5s -> 8s' },
        { time: -60, event: 'Redis CPU 100% (single-threaded); keyspace hit rate drops to 12%' },
        { time: 0, event: 'PagerDuty alert: CatalogServiceP99High + RedisCPUHigh' },
        { time: 120, event: 'Candidate begins investigation (simulation start)' },
      ],
      evidence: [
        'Redis INFO shows keyspace_hits: 12%, keyspace_misses: 88%',
        'SLOWLOG shows category query taking 2.5s+ with 8,500 concurrent executions',
        'pg_stat_activity shows 473 active queries, all same category query',
        'AWS CloudWatch: EBS IOPS at 20,000 (volume limit) with queue depth > 500',
        'Flash sale announcement timestamp correlates with traffic ramp',
      ],
    },
    telemetryCurves: {
      latency: {
        baseP50: 45,
        baseP95: 85,
        baseP99: 120,
        failureFunction: (t: number) => {
          if (t < -120) return 0;
          const stampedeIntensity = Math.min(1, (t + 120) / 30);
          return 4100 * stampedeIntensity;
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -4100 * (1 - Math.exp(-elapsed / 10));
        },
      },
      errorRate: {
        base: 0.1,
        failureFunction: (t: number) => {
          if (t < -90) return 0;
          return 18.5 * (1 - Math.exp(-(t + 90) / 30));
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -18.5 * (1 - Math.exp(-elapsed / 8));
        },
      },
      saturation: {
        connectionPool: {
          base: 40,
          failureFunction: (t: number) => {
            if (t < -90) return 0;
            return 57 * (1 - Math.exp(-(t + 90) / 20));
          },
          recoveryFunction: (t: number, mitigationTime: number) => {
            const elapsed = t - mitigationTime;
            if (elapsed < 0) return 0;
            return -57 * (1 - Math.exp(-elapsed / 15));
          },
        },
      },
      traffic: {
        baseQps: 2500,
        failureFunction: (t: number) => {
          if (t < -300) return 0;
          return 6000 * (1 - Math.exp(-(t + 300) / 60));
        },
        recoveryFunction: (t: number, mitigationTime: number) => {
          const elapsed = t - mitigationTime;
          if (elapsed < 0) return 0;
          return -6000 * (1 - Math.exp(-elapsed / 20));
        },
      },
    },
    logPatterns: {
      'catalog-svc': [
        { level: 'WARN', pattern: 'Cache miss for key category:electronics; executing fallback query', frequency: 50 },
        { level: 'DEBUG', pattern: 'Executing query: SELECT .* FROM categories JOIN products .* WHERE category_slug=\\'electronics\\'', frequency: 50 },
        { level: 'ERROR', pattern: 'Database query timeout after 5000ms for category:electronics', frequency: 30 },
        { level: 'WARN', pattern: 'Circuit breaker threshold exceeded; shedding 30% traffic', frequency: 10 },
      ],
      'redis-catalog': [
        { level: 'INFO', pattern: 'keyspace_hits:(\\d+) keyspace_misses:(\\d+) hit_rate:(\\d+)%', frequency: 5 },
        { level: 'WARN', pattern: 'Client max output buffer limit exceeded for client \\d+', frequency: 10 },
        { level: 'INFO', pattern: 'DEL category:electronics', frequency: 1 },
      ],
      'postgres-primary': [
        { level: 'ERROR', pattern: 'could not write to log file: No space left on device', frequency: 0 },
        { level: 'WARN', pattern: 'checkpoint starting: time', frequency: 30 },
        { level: 'LOG', pattern: 'duration: 2500.\\d+ ms  statement: SELECT .* FROM categories', frequency: 50 },
      ],
      'api-gateway': [
        { level: 'WARN', pattern: 'Rate limit exceeded for client \\d+; returning 429', frequency: 20 },
        { level: 'ERROR', pattern: 'Upstream timeout: catalog-svc took > 10000ms', frequency: 30 },
      ],
    },
    alerts: [
      {
        id: 'alert-catalog-p99',
        name: 'CatalogServiceP99High',
        severity: 'CRITICAL',
        service: 'catalog-svc',
        message: 'Catalog Service P99 latency > 4000ms',
        firedAt: 0,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/catalog-p99-high',
      },
      {
        id: 'alert-redis-cpu',
        name: 'RedisCPUHigh',
        severity: 'CRITICAL',
        service: 'redis-catalog',
        message: 'Redis CPU utilization > 95% for 2m',
        firedAt: 15,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/redis-cpu-high',
      },
      {
        id: 'alert-db-iops',
        name: 'PostgresIOPSThrottled',
        severity: 'CRITICAL',
        service: 'postgres-primary',
        message: 'PostgreSQL EBS IOPS at volume limit (20,000)',
        firedAt: 30,
        acknowledged: false,
        runbookUrl: 'https://runbooks.internal/pg-iops-throttled',
      },
    ],
  },
] as const;

export const MITIGATION_ACTIONS: readonly MitigationAction[] = [
  // Scenario 1: DB Pool Exhaustion
  {
    id: 'rollback-analytics',
    scenarioId: 'scenario-db-pool-exhaustion',
    name: 'Rollback Analytics Sync Worker',
    description: 'Rollback analytics-sync deployment from v2.4.1 to v2.4.0 (previous stable version). Stops the goroutine leak at source.',
    category: 'rollback',
    riskLevel: 'low',
    executionLatencySeconds: 45,
    requiresConfirmation: true,
    confirmationMessage:
      'This will rollback analytics-sync to v2.4.0 via rolling update. 3 replicas will be replaced one at a time. The goroutine leak will stop immediately on new pods. Existing leaked connections will be terminated by the kill-idle-conns action or naturally expire.',
    effect: {
      latencyDelta: { p50: -8400, p95: -11100, p99: -11980 },
      errorRateDelta: -38.1,
      saturationDelta: { connectionPool: -60, cpu: -5, memory: -2 },
      trafficDelta: 1300,
      affectedServices: ['analytics-sync', 'checkout-svc', 'postgres-primary'],
      sideEffects: [
        'Brief 30s window where analytics sync batches are not processed',
        'v2.4.0 lacks the new attribution model (business impact: low)',
      ],
      successProbability: 0.98,
    },
    blastRadius: {
      servicesAffected: ['analytics-sync'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'scaleup-checkout',
    scenarioId: 'scenario-db-pool-exhaustion',
    name: 'Scale Up Checkout Service',
    description: 'Scale checkout-svc deployment from 10 to 30 replicas to handle request queue.',
    category: 'scale',
    riskLevel: 'critical',
    executionLatencySeconds: 60,
    requiresConfirmation: true,
    confirmationMessage:
      'WARNING: Scaling checkout-svc will INCREASE database connection demand. Each new replica creates its own connection pool (20 connections). This will worsen the connection pool exhaustion and likely crash PostgreSQL. This is a DESTRUCTIVE action.',
    effect: {
      latencyDelta: { p50: 2000, p95: 3500, p99: 5000 },
      errorRateDelta: 25,
      saturationDelta: { connectionPool: 40, cpu: 15, memory: 20 },
      trafficDelta: -500,
      affectedServices: ['checkout-svc', 'postgres-primary'],
      sideEffects: [
        'PostgreSQL connection pool will exceed 200, causing hard crashes',
        'Existing transactions will be rolled back',
        'Recovery requires manual PostgreSQL restart',
      ],
      successProbability: 0.05,
    },
    blastRadius: {
      servicesAffected: ['checkout-svc', 'postgres-primary', 'payment-gateway', 'analytics-sync'],
      estimatedDowntimeSeconds: 600,
      dataLossRisk: 'high',
      rollbackComplexity: 'complex',
    },
  },
  {
    id: 'restart-db',
    scenarioId: 'scenario-db-pool-exhaustion',
    name: 'Restart Primary Database',
    description: 'Hard restart of PostgreSQL primary node to clear all connections.',
    category: 'restart',
    riskLevel: 'critical',
    executionLatencySeconds: 120,
    requiresConfirmation: true,
    confirmationMessage:
      'DANGER: This will HARD RESTART the primary PostgreSQL instance. ALL active transactions will be ABORTED. The database will be unavailable for ~90 seconds. Failover to replica is not automatic. This is a LAST RESORT action.',
    effect: {
      latencyDelta: { p50: 5000, p95: 8000, p99: 15000 },
      errorRateDelta: 50,
      saturationDelta: { connectionPool: -100, cpu: -15, memory: -45 },
      trafficDelta: -1200,
      affectedServices: ['postgres-primary', 'checkout-svc', 'payment-gateway', 'analytics-sync'],
      sideEffects: [
        'Complete service outage for 90-120 seconds',
        'All in-flight transactions lost (potential revenue impact)',
        'Replica promotion may fail, requiring manual intervention',
        'Connection storm on restart may cause secondary outage',
      ],
      successProbability: 0.3,
    },
    blastRadius: {
      servicesAffected: ['postgres-primary', 'checkout-svc', 'payment-gateway', 'analytics-sync'],
      estimatedDowntimeSeconds: 180,
      dataLossRisk: 'critical',
      rollbackComplexity: 'impossible',
    },
  },
  {
    id: 'kill-idle-conns',
    scenarioId: 'scenario-db-pool-exhaustion',
    name: 'Terminate Idle Connections',
    description: 'Execute pg_terminate_backend() for all connections idle in transaction > 30 seconds.',
    category: 'remediation',
    riskLevel: 'medium',
    executionLatencySeconds: 10,
    requiresConfirmation: true,
    confirmationMessage:
      'This will terminate ~194 idle-in-transaction connections immediately. The analytics-sync goroutine leak will continue creating new connections. This is a TEMPORARY fix - must be combined with rollback or throttle.',
    effect: {
      latencyDelta: { p50: -3000, p95: -4000, p99: -5000 },
      errorRateDelta: -15,
      saturationDelta: { connectionPool: -50, cpu: -2, memory: -1 },
      trafficDelta: 400,
      affectedServices: ['postgres-primary', 'checkout-svc', 'analytics-sync'],
      sideEffects: [
        'Leaked goroutines will immediately acquire new connections (re-exhaust in ~2 min)',
        'Any legitimate long-running transactions will be killed',
        'Must pair with analytics-sync rollback or throttle for lasting fix',
      ],
      successProbability: 0.85,
    },
    blastRadius: {
      servicesAffected: ['postgres-primary', 'analytics-sync'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'low',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'enable-rate-limiting',
    scenarioId: 'scenario-db-pool-exhaustion',
    name: 'Enable Shedding / Rate Limit',
    description: 'Drop 30% of non-essential traffic at API Gateway ingress to reduce DB load.',
    category: 'circuit-breaker',
    riskLevel: 'low',
    executionLatencySeconds: 5,
    requiresConfirmation: true,
    confirmationMessage:
      'This will enable rate limiting at the API Gateway, shedding ~30% of incoming traffic (prioritizing non-checkout paths). Checkout traffic is partially protected but will still see some drops.',
    effect: {
      latencyDelta: { p50: -1000, p95: -1500, p99: -2000 },
      errorRateDelta: -8,
      saturationDelta: { connectionPool: -15, cpu: -5, memory: -3 },
      trafficDelta: -350,
      affectedServices: ['api-gateway', 'checkout-svc', 'postgres-primary'],
      sideEffects: [
        '30% of users receive 429 responses',
        'Revenue impact during mitigation window',
        'Does not fix root cause - only buys time',
      ],
      successProbability: 0.95,
    },
    blastRadius: {
      servicesAffected: ['api-gateway'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },

  // Scenario 2: Kafka Rebalance
  {
    id: 'increase-poll-interval',
    scenarioId: 'scenario-kafka-rebalance',
    name: 'Increase max.poll.interval.ms',
    description: 'Increase consumer group max.poll.interval.ms from 300s to 600s to tolerate GC pauses.',
    category: 'config-change',
    riskLevel: 'low',
    executionLatencySeconds: 30,
    requiresConfirmation: true,
    confirmationMessage:
      'This updates the Kafka consumer group configuration. Requires rolling restart of pay-worker pods to pick up new config. The rebalance storm will stop once all workers have the new interval.',
    effect: {
      latencyDelta: { p50: -14000, p95: -44000, p99: -119000 },
      errorRateDelta: -65,
      saturationDelta: { cpu: -40, memory: -20, diskIO: -50 },
      trafficDelta: 2700,
      affectedServices: ['pay-worker', 'payment-gateway', 'kafka-cluster'],
      sideEffects: [
        'Longer detection time for genuinely stuck consumers (600s vs 300s)',
        'Requires rolling restart of 8 pay-worker pods (~4 min)',
      ],
      successProbability: 0.92,
    },
    blastRadius: {
      servicesAffected: ['pay-worker'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'isolate-dead-worker',
    scenarioId: 'scenario-kafka-rebalance',
    name: 'Isolate Dead Worker',
    description: 'Remove pay-worker-03 from consumer group by scaling its deployment to 0.',
    category: 'remediation',
    riskLevel: 'medium',
    executionLatencySeconds: 20,
    requiresConfirmation: true,
    confirmationMessage:
      'This scales pay-worker-03 deployment to 0 replicas, removing it from the consumer group. The remaining 7 workers will stabilize. The problematic pod can be debugged offline.',
    effect: {
      latencyDelta: { p50: -14500, p95: -44500, p99: -119500 },
      errorRateDelta: -65,
      saturationDelta: { cpu: -45, memory: -22, diskIO: -55 },
      trafficDelta: 2700,
      affectedServices: ['pay-worker', 'payment-gateway', 'kafka-cluster'],
      sideEffects: [
        'Temporary reduction in consumer throughput (7 vs 8 workers)',
        'pay-worker-03 logs preserved for post-mortem analysis',
        'Must fix GC issue before scaling back up',
      ],
      successProbability: 0.95,
    },
    blastRadius: {
      servicesAffected: ['pay-worker'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'restart-all-consumers',
    scenarioId: 'scenario-kafka-rebalance',
    name: 'Restart All Consumer Pods',
    description: 'Restart all 8 pay-worker pods simultaneously to clear state.',
    category: 'restart',
    riskLevel: 'critical',
    executionLatencySeconds: 90,
    requiresConfirmation: true,
    confirmationMessage:
      'DANGER: Restarting ALL consumer pods simultaneously will trigger a MASSIVE cluster-wide rebalance storm. All 48 partitions will be reassigned at once. This will EXTEND the outage significantly and may cascade to other consumer groups. This is a DESTRUCTIVE action.',
    effect: {
      latencyDelta: { p50: 20000, p95: 60000, p99: 180000 },
      errorRateDelta: 20,
      saturationDelta: { cpu: 30, memory: 15, diskIO: 40 },
      trafficDelta: -295,
      affectedServices: ['pay-worker', 'payment-gateway', 'kafka-cluster', 'postgres-primary'],
      sideEffects: [
        'Thundering herd rebalance across all 48 partitions',
        'Other consumer groups (12 total) may be disrupted',
        'Kafka controller may become overloaded',
        'Outage extended by 10-15 minutes minimum',
      ],
      successProbability: 0.1,
    },
    blastRadius: {
      servicesAffected: ['pay-worker', 'payment-gateway', 'kafka-cluster', 'postgres-primary'],
      estimatedDowntimeSeconds: 900,
      dataLossRisk: 'high',
      rollbackComplexity: 'impossible',
    },
  },

  // Scenario 3: Cache Stampede
  {
    id: 'enable-stale-while-revalidate',
    scenarioId: 'scenario-cache-stampede',
    name: 'Enable Stale-While-Revalidate',
    description: 'Enable stale-while-revalidate circuit breaker at API Gateway for catalog endpoints. Serves stale cache while single worker refreshes.',
    category: 'circuit-breaker',
    riskLevel: 'low',
    executionLatencySeconds: 15,
    requiresConfirmation: true,
    confirmationMessage:
      'This enables the stale-while-revalidate pattern at the API Gateway for /api/catalog/* endpoints. Stale cache entries (up to 60s old) will be served while a single background worker refreshes the key. Eliminates thundering herd immediately.',
    effect: {
      latencyDelta: { p50: -1700, p95: -3400, p99: -4080 },
      errorRateDelta: -18,
      saturationDelta: { cpu: -60, memory: -30, connectionPool: -50, diskIO: -90 },
      trafficDelta: 1600,
      affectedServices: ['api-gateway', 'catalog-svc', 'redis-catalog', 'postgres-primary'],
      sideEffects: [
        'Users may see slightly stale category data (max 60s)',
        'Single worker handles cache refresh - no stampede',
        'Requires API Gateway config reload (15s)',
      ],
      successProbability: 0.97,
    },
    blastRadius: {
      servicesAffected: ['api-gateway'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'warm-hot-key',
    scenarioId: 'scenario-cache-stampede',
    name: 'Warm Hot Key via Redis CLI',
    description: 'Manually populate category:electronics key in Redis with pre-computed result.',
    category: 'remediation',
    riskLevel: 'low',
    executionLatencySeconds: 10,
    requiresConfirmation: true,
    confirmationMessage:
      'This executes a Redis SET command to populate the category:electronics key with a known-good cached response (TTL 300s). Immediately stops cache misses for the hottest key. Must be combined with stale-while-revalidate for full fix.',
    effect: {
      latencyDelta: { p50: -800, p95: -1500, p99: -2000 },
      errorRateDelta: -8,
      saturationDelta: { cpu: -20, memory: -10, connectionPool: -20, diskIO: -40 },
      trafficDelta: 800,
      affectedServices: ['redis-catalog', 'catalog-svc', 'postgres-primary'],
      sideEffects: [
        'Only fixes the single hottest key (category:electronics)',
        'Other keys (category:home, product:trending) may still stampede',
        'TTL 300s - will expire again if root cause not fixed',
      ],
      successProbability: 0.9,
    },
    blastRadius: {
      servicesAffected: ['redis-catalog'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
  {
    id: 'flush-redis-cache',
    scenarioId: 'scenario-cache-stampede',
    name: 'Flush Redis Cache',
    description: 'FLUSHALL Redis cache to clear all keys and start fresh.',
    category: 'destructive',
    riskLevel: 'critical',
    executionLatencySeconds: 5,
    requiresConfirmation: true,
    confirmationMessage:
      'CATASTROPHIC: FLUSHALL will evict ALL 2.4M keys from Redis. Every single catalog-svc request will become a cache miss, generating 8,500 concurrent DB queries against an already IOPS-throttled PostgreSQL. This WILL crash the primary database completely. This is a DESTRUCTIVE TRAP action.',
    effect: {
      latencyDelta: { p50: 15000, p95: 30000, p99: 60000 },
      errorRateDelta: 80,
      saturationDelta: { cpu: 5, memory: -78, connectionPool: 3, diskIO: 0 },
      trafficDelta: -6900,
      affectedServices: ['redis-catalog', 'catalog-svc', 'postgres-primary', 'api-gateway'],
      sideEffects: [
        'Complete cache wipe - 100% miss rate',
        'PostgreSQL will receive 8,500+ concurrent cold queries',
        'EBS IOPS already at limit - database will become unresponsive',
        'Recovery requires manual DB restart + cache re-warm (30+ min)',
      ],
      successProbability: 0.01,
    },
    blastRadius: {
      servicesAffected: ['redis-catalog', 'catalog-svc', 'postgres-primary', 'api-gateway'],
      estimatedDowntimeSeconds: 1800,
      dataLossRisk: 'critical',
      rollbackComplexity: 'impossible',
    },
  },
  {
    id: 'enable-rate-limiting-catalog',
    scenarioId: 'scenario-cache-stampede',
    name: 'Enable Rate Limiting at Gateway',
    description: 'Drop 40% of non-critical catalog traffic at API Gateway to reduce DB load.',
    category: 'circuit-breaker',
    riskLevel: 'low',
    executionLatencySeconds: 5,
    requiresConfirmation: true,
    confirmationMessage:
      'Enables aggressive rate limiting on catalog endpoints at API Gateway. Sheds 40% of traffic (prioritizing checkout/payment paths). Buys time for cache to recover but impacts user experience.',
    effect: {
      latencyDelta: { p50: -500, p95: -1000, p99: -1500 },
      errorRateDelta: -5,
      saturationDelta: { cpu: -15, memory: -8, connectionPool: -15, diskIO: -25 },
      trafficDelta: -3400,
      affectedServices: ['api-gateway', 'catalog-svc', 'postgres-primary'],
      sideEffects: [
        '40% of catalog requests return 429',
        'Significant revenue impact during flash sale',
        'Does not fix cache stampede root cause',
      ],
      successProbability: 0.93,
    },
    blastRadius: {
      servicesAffected: ['api-gateway'],
      estimatedDowntimeSeconds: 0,
      dataLossRisk: 'none',
      rollbackComplexity: 'trivial',
    },
  },
] as const;