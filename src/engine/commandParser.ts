import type { Scenario, LogEntry } from '../types/incident';
import type { CommandContext } from '../types/terminal';
import { SCENARIOS, DEFAULT_SCENARIO_ID } from '../data/scenarioCatalog';

interface Pod {
  name: string;
  namespace: string;
  status: string;
  ready: string;
  restarts: number;
  age: string;
  node?: string;
  ip?: string;
}

interface KubectlTopEntry {
  name: string;
  namespace: string;
  cpu: string;
  memory: string;
}

interface CurlResponse {
  headers: string;
  body: string;
}

interface CommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
}

interface ParsedCommand {
  command: string;
  args: string[];
  flags: Record<string, string | boolean>;
  raw: string;
}

interface CommandHandler {
  (parsed: ParsedCommand, context: CommandContext): CommandOutput;
}

const commandHistory: string[] = [];
const MAX_HISTORY = 100;

const LOCAL_MOCK_PODS: Record<string, Pod[]> = {
  'scenario-db-pool-exhaustion': [
    { name: 'checkout-svc-7d9f8b2c4-x2w91', namespace: 'prod', status: 'Running', ready: '1/1', restarts: 0, age: '4h', node: 'ip-10-0-1-45.ec2.internal', ip: '10.244.1.15' },
    { name: 'analytics-sync-5f6c2a1b8-m3p4q', namespace: 'prod', status: 'Running', ready: '1/1', restarts: 2, age: '18m', node: 'ip-10-0-2-12.ec2.internal', ip: '10.244.2.22' },
    { name: 'payment-gateway-9b4e7f2a3-k8l2r', namespace: 'prod', status: 'CrashLoopBackOff', ready: '0/1', restarts: 14, age: '12d', node: 'ip-10-0-3-78.ec2.internal', ip: '10.244.3.33' },
    { name: 'postgres-primary-0', namespace: 'prod', status: 'Running', ready: '1/1', restarts: 0, age: '45d', node: 'ip-10-0-1-45.ec2.internal', ip: '10.244.1.10' },
    { name: 'redis-catalog-6c8d9e0f1-v5n6b', namespace: 'prod', status: 'Running', ready: '1/1', restarts: 0, age: '18d', node: 'ip-10-0-2-12.ec2.internal', ip: '10.244.2.40' },
  ],
};

const LOCAL_MOCK_LOGS: Record<string, LogEntry[]> = {
  'scenario-db-pool-exhaustion': [
    { id: 'log-1', timestamp: 0, severity: 'INFO', service: 'checkout-svc', pod: 'checkout-svc-7d9f8b2c4-x2w91', message: 'Service started successfully', fields: {} },
    { id: 'log-2', timestamp: 30, severity: 'WARN', service: 'checkout-svc', pod: 'checkout-svc-7d9f8b2c4-x2w91', message: 'Connection pool utilization at 85%', fields: {} },
    { id: 'log-3', timestamp: 60, severity: 'ERROR', service: 'checkout-svc', pod: 'checkout-svc-7d9f8b2c4-x2w91', message: 'Failed to acquire connection from pool after 5s timeout', fields: {} },
    { id: 'log-4', timestamp: 90, severity: 'ERROR', service: 'payment-gateway', pod: 'payment-gateway-9b4e7f2a3-k8l2r', message: 'Upstream checkout-svc unavailable', fields: {} },
    { id: 'log-5', timestamp: 120, severity: 'FATAL', service: 'postgres-primary', pod: 'postgres-primary-0', message: 'Remaining connection slots are reserved for non-replication superuser connections', fields: {} },
  ],
};

const LOCAL_MOCK_PG_STAT_ACTIVITY = `datid | datname  | pid  | usename | application_name | client_addr | client_port |         backend_start         |         state         |         query
--------+----------+------+---------+------------------+-------------+-------------+-------------------------------+-----------+----------------------------------------------------------
  16384 | postgres | 1242 | postgres | psql             | 10.244.1.10 |         512 | 2024-01-15 09:00:00+00        | active    | SELECT count(*) FROM pg_stat_activity;
  16384 | postgres | 1243 | checkout | checkout-svc     | 10.244.1.15 |         513 | 2024-01-15 08:55:00+00        | idle in transaction | BEGIN;
  16384 | postgres | 1244 | checkout | checkout-svc     | 10.244.1.15 |         514 | 2024-01-15 08:55:01+00        | idle      | <null>
(5 rows)`;

const LOCAL_MOCK_CURL_RESPONSES: Record<string, CurlResponse> = {
  'checkout-svc': {
    headers: 'HTTP/1.1 503 Service Unavailable\ncontent-type: application/json\nretry-after: 5',
    body: '{"status":"unhealthy","reason":"database connection pool exhausted","details":{"pool_used":198,"pool_max":200}}',
  },
  'analytics-sync': {
    headers: 'HTTP/1.1 200 OK\ncontent-type: application/json',
    body: '{"status":"ok","lag":0}',
  },
  'payment-gateway': {
    headers: 'HTTP/1.1 502 Bad Gateway\ncontent-type: application/json',
    body: '{"error":"upstream checkout-svc unreachable"}',
  },
  default: {
    headers: 'HTTP/1.1 404 Not Found\ncontent-type: text/plain',
    body: 'Not Found',
  },
};

const LOCAL_MOCK_KUBECTL_TOP: Record<string, KubectlTopEntry[]> = {
  'scenario-db-pool-exhaustion': [
    { name: 'checkout-svc-7d9f8b2c4-x2w91', namespace: 'prod', cpu: '245m', memory: '512Mi' },
    { name: 'analytics-sync-5f6c2a1b8-m3p4q', namespace: 'prod', cpu: '98m', memory: '256Mi' },
    { name: 'payment-gateway-9b4e7f2a3-k8l2r', namespace: 'prod', cpu: '15m', memory: '128Mi' },
    { name: 'postgres-primary-0', namespace: 'prod', cpu: '890m', memory: '4096Mi' },
    { name: 'redis-catalog-6c8d9e0f1-v5n6b', namespace: 'prod', cpu: '45m', memory: '192Mi' },
  ],
};

function parseCommand(input: string): ParsedCommand {
  const trimmed = input.trim();
  if (!trimmed) {
    return { command: '', args: [], flags: {}, raw: input };
  }

  const parts = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  const command = parts[0]?.replace(/^["']|["']$/g, '') || '';
  const args: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i].replace(/^["']|["']$/g, '');
    if (part.startsWith('--')) {
      const eqIndex = part.indexOf('=');
      if (eqIndex > 2) {
        flags[part.slice(2, eqIndex)] = part.slice(eqIndex + 1);
      } else {
        flags[part.slice(2)] = true;
      }
    } else if (part.startsWith('-') && part.length > 1) {
      for (let j = 1; j < part.length; j++) {
        flags[part[j]] = true;
      }
    } else {
      args.push(part);
    }
  }

  return { command, args, flags, raw: input };
}

function getCurrentScenario(): Scenario {
  return SCENARIOS.find(s => s.id === DEFAULT_SCENARIO_ID) || SCENARIOS[0];
}

function getPodsForScenario(scenarioId: string): Pod[] {
  return LOCAL_MOCK_PODS[scenarioId] || LOCAL_MOCK_PODS[DEFAULT_SCENARIO_ID] || [];
}

function getLogsForScenario(scenarioId: string): LogEntry[] {
  return LOCAL_MOCK_LOGS[scenarioId] || LOCAL_MOCK_LOGS[DEFAULT_SCENARIO_ID] || [];
}

function formatPodsStandard(pods: Pod[]): string {
  if (pods.length === 0) return 'No resources found';
  const lines = ['NAME                                 READY   STATUS    RESTARTS   AGE'];
  for (const p of pods) {
    lines.push(`${p.name.padEnd(36)} ${p.ready.padEnd(7)} ${p.status.padEnd(9)} ${String(p.restarts).padEnd(9)} ${p.age}`);
  }
  return lines.join('\n');
}

function formatPodsWide(pods: Pod[]): string {
  if (pods.length === 0) return 'No resources found';
  const lines = ['NAME                                 READY   STATUS    RESTARTS   AGE     IP               NODE'];
  for (const p of pods) {
    lines.push(`${p.name.padEnd(36)} ${p.ready.padEnd(7)} ${p.status.padEnd(9)} ${String(p.restarts).padEnd(9)} ${p.age.padEnd(7)} ${(p.ip || '<none>').padEnd(16)} ${p.node || '<none>'}`);
  }
  return lines.join('\n');
}

function formatPodDescribe(pod: Pod): string {
  return `Name:               ${pod.name}\nNamespace:          ${pod.namespace}\nStatus:             ${pod.status}\nReady:              ${pod.ready}\nRestarts:           ${pod.restarts}\nAge:                ${pod.age}\nNode:               ${pod.node || '<none>'}\nIP:                 ${pod.ip || '<none>'}\nEvents:             <none>`;
}

function formatDeploymentDescribe(name: string): string {
  return `Name:                   ${name}\nNamespace:              prod\nCreationTimestamp:      2024-01-15 08:00:00 +0000 UTC\nLabels:                 app=${name}\nSelector:               app=${name}\nReplicas:               3 desired | 3 updated | 3 total | 3 available\nStrategyType:           RollingUpdate\nMinReadySeconds: