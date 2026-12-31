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
  ],
};

function parseCommand(raw: string): ParsedCommand {
  const trimmed = raw.trim();
  const parts = trimmed.split(/\s+/);
  const command = parts[0] ?? '';
  const args: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (part.startsWith('--')) {
      const eqIndex = part.indexOf('=');
      if (eqIndex !== -1) {
        const key = part.slice(2, eqIndex);
        const value = part.slice(eqIndex + 1);
        flags[key] = value;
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

  return { command, args, flags, raw: trimmed };
}

function getPodsForScenario(scenarioId: string): Pod[] {
  return LOCAL_MOCK_PODS[scenarioId] ?? [];
}

function getLogsForScenario(scenarioId: string): LogEntry[] {
  return LOCAL_MOCK_LOGS[scenarioId] ?? [];
}

function handleKubectl(parsed: ParsedCommand, context: CommandContext): CommandOutput {
  const args = parsed.args;
  if (args.length === 0) {
    return { stdout: 'Unknown command. Usage: kubectl <subcommand> [flags]', stderr: '', exitCode: 1 };
  }

  const subcommand = args[0];
  const scenarioId = context.env['SCENARIO_ID'] ?? DEFAULT_SCENARIO_ID;

  if (subcommand === 'get' && args.includes('pods')) {
    const pods = getPodsForScenario(scenarioId);
    const lines = ['NAME                                                           READY   STATUS    RESTARTS   AGE     IP             NODE'];
    for (const pod of pods) {
      lines.push(
        `${pod.name.padEnd(60)} ${pod.ready.padEnd(7)} ${pod.status.padEnd(9)} ${String(pod.restarts).padEnd(10)} ${pod.age.padEnd(7)} ${pod.ip ?? 'N/A'.padEnd(14)} ${pod.node ?? 'N/A'}`
      );
    }
    return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
  }

  if (subcommand === 'top' && args.includes('pods')) {
    const tops = LOCAL_MOCK_KUBECTL_TOP[scenarioId] ?? [];
    const lines = ['NAME                                                           CPU(cores)   MEMORY(bytes)'];
    for (const entry of tops) {
      lines.push(`${entry.name.padEnd(60)} ${entry.cpu.padEnd(12)} ${entry.memory}`);
    }
    return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
  }

  return { stdout: `Unknown kubectl subcommand: ${subcommand}`, stderr: '', exitCode: 1 };
}

function handlePsql(parsed: ParsedCommand, context: CommandContext): CommandOutput {
  const args = parsed.args;
  if (args.length === 0) {
    return { stdout: 'psql: could not connect to server: No command specified', stderr: '', exitCode: 1 };
  }

  const scenarioId = context.env['SCENARIO_ID'] ?? DEFAULT_SCENARIO_ID;

  if (args.includes('-c')) {
    const cIndex = args.indexOf('-c');
    const query = args[cIndex + 1];
    if (query && query.toLowerCase().includes('pg_stat_activity')) {
      return { stdout: LOCAL_MOCK_PG_STAT_ACTIVITY, stderr: '', exitCode: 0 };
    }
    return { stdout: `Query executed: ${query}`, stderr: '', exitCode: 0 };
  }

  return { stdout: LOCAL_MOCK_PG_STAT_ACTIVITY, stderr: '', exitCode: 0 };
}

function handleCurl(parsed: ParsedCommand, context: CommandContext): CommandOutput {
  const args = parsed.args;
  if (args.length === 0) {
    return { stdout: 'curl: no URL specified', stderr: '', exitCode: 1 };
  }

  const url = args[0];
  let serviceName = url.replace(/https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');

  const response = LOCAL_MOCK_CURL_RESPONSES[serviceName] ?? LOCAL_MOCK_CURL_RESPONSES.default;
  return { stdout: `${response.headers}\n\n${response.body}`, stderr: '', exitCode: 0 };
}

function handleHistory(parsed: ParsedCommand, context: CommandContext): CommandOutput {
  if (commandHistory.length === 0) {
    return { stdout: '', stderr: '', exitCode: 0 };
  }
  const lines = commandHistory.map((entry, index) => `${index + 1}  ${entry}`).join('\n');
  return { stdout: lines, stderr: '', exitCode: 0 };
}

function handleHelp(parsed: ParsedCommand, context: CommandContext): CommandOutput {
  const helpText = `Available commands:
  kubectl get pods          - List pods in the current scenario
  kubectl top pods          - Show resource usage for pods
  psql -c "<query>"         - Run a SQL query (try SELECT * FROM pg_stat_activity)
  curl <url>                - Fetch an endpoint (e.g. http://checkout-svc)
  history                   - Show command history
  help                      - Show this help message
  clear                     - Clear the terminal`;
  return { stdout: helpText, stderr: '', exitCode: 0 };
}

const HANDLERS: Record<string, CommandHandler> = {
  kubectl: handleKubectl,
  psql: handlePsql,
  curl: handleCurl,
  history: handleHistory,
  help: handleHelp,
};

export function executeCommand(raw: string, context: CommandContext): CommandOutput {
  const parsed = parseCommand(raw);
  commandHistory.push(raw);
  if (commandHistory.length > MAX_HISTORY) {
    commandHistory.shift();
  }

  const handler = HANDLERS[parsed.command];
  if (!handler) {
    return { stdout: `Command not found: ${parsed.command}`, stderr: '', exitCode: 127 };
  }

  return handler(parsed, context);
}

export { parseCommand, CommandHandler, type ParsedCommand, type CommandOutput };