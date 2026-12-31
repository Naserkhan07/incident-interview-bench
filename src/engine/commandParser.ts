import type { Scenario, Service, Pod, LogEntry } from '../types/incident';
import type { TerminalCommand, TerminalOutput, CommandContext } from '../types/terminal';
import { SCENARIOS } from '../data/scenarioCatalog';
import { MOCK_PODS, MOCK_LOGS, MOCK_PG_STAT_ACTIVITY, MOCK_CURL_RESPONSES, MOCK_KUBECTL_TOP } from '../data/mockData';

interface ParsedCommand {
  command: string;
  args: string[];
  flags: Record<string, string | boolean>;
  raw: string;
}

interface CommandHandler {
  (parsed: ParsedCommand, context: CommandContext): TerminalOutput;
}

const commandHistory: string[] = [];
const MAX_HISTORY = 100;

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

function getCurrentScenario(context: CommandContext): Scenario {
  return SCENARIOS.find(s => s.id === context.scenarioId) || SCENARIOS[0];
}

function getPodsForScenario(scenarioId: string): Pod[] {
  return MOCK_PODS[scenarioId] || MOCK_PODS['scenario-db-pool-exhaustion'] || [];
}

function getLogsForScenario(scenarioId: string): LogEntry[] {
  return MOCK_LOGS[scenarioId] || MOCK_LOGS['scenario-db-pool-exhaustion'] || [];
}

const handlers: Record<string, CommandHandler> = {
  kubectl: (parsed, context) => {
    const subcommand = parsed.args[0];
    const scenario = getCurrentScenario(context);
    const pods = getPodsForScenario(scenario.id);

    switch (subcommand) {
      case 'get': {
        const resource = parsed.args[1];
        const namespace = parsed.flags.n || parsed.flags.namespace || 'default';
        const output = parsed.flags.o || parsed.flags.output || '';

        if (resource === 'pods' || resource === 'pod') {
          const filtered = pods.filter(p => 
            !namespace || namespace === 'all' || p.namespace === namespace
          );
          
          if (output === 'wide') {
            return {
              stdout: formatPodsWide(filtered),
              stderr: '',
              exitCode: 0,
            };
          }
          return {
            stdout: formatPodsStandard(filtered),
            stderr: '',
            exitCode: 0,
          };
        }
        if (resource === 'nodes') {
          return {
            stdout: `NAME                    STATUS   ROLES    AGE   VERSION\n` +
                    `ip-10-0-1-45.ec2.internal   Ready    <none>   45d   v1.28.4\n` +
                    `ip-10-0-2-12.ec2.internal   Ready    <none>   45d   v1.28.4\n` +
                    `ip-10-0-3-78.ec2.internal   Ready    <none>   45d   v1.28.4`,
            stderr: '',
            exitCode: 0,
          };
        }
        if (resource === 'deployments' || resource === 'deploy') {
          return {
            stdout: `NAME               READY   UP-TO-DATE   AVAILABLE   AGE\n` +
                    `checkout-svc       10/10   10           10          4h\n` +
                    `analytics-sync     1/1     1            1           18m\n` +
                    `payment-gateway    3/3     3            3           12d`,
            stderr: '',
            exitCode: 0,
          };
        }
        if (resource === 'services' || resource === 'svc') {
          return {
            stdout: `NAME               TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)        AGE\n` +
                    `checkout-svc       ClusterIP   10.96.14.21     <none>        80/TCP         4h\n` +
                    `analytics-sync     ClusterIP   10.96.45.12     <none>        8080/TCP       18m\n` +
                    `payment-gateway    ClusterIP   10.96.78.34     <none>        80/TCP         12d\n` +
                    `postgres-primary   ClusterIP   10.96.12.5      <none>        5432/TCP       45d\n` +
                    `redis-catalog      ClusterIP   10.96.90.1      <none>        6379/TCP       18d`,
            stderr: '',
            exitCode: 0,
          };
        }
        return {
          stdout: '',
          stderr: `error: the server doesn't have a resource type "${resource}"`,
          exitCode: 1,
        };
      }

      case 'describe': {
        const resource = parsed.args[1];
        const name = parsed.args[2];
        const namespace = parsed.flags.n || parsed.flags.namespace || 'prod';

        if (resource === 'pod' && name) {
          const pod = pods.find(p => p.name === name);
          if (pod) {
            return {
              stdout: formatPodDescribe(pod),
              stderr: '',
              exitCode: 0,
            };
          }
          return {
            stdout: '',
            stderr: `Error from server (NotFound): pods "${name}" not found`,
            exitCode: 1,
          };
        }
        if (resource === 'deployment' && name) {
          return {
            stdout: formatDeploymentDescribe(name),
            stderr: '',
            exitCode: 0,
          };
        }
        return {
          stdout: '',
          stderr: `error: unknown resource type: ${resource}`,
          exitCode: 1,
        };
      }

      case 'logs': {
        const name = parsed.args[1];
        const tail = parsed.flags.tail ? parseInt(parsed.flags.tail as string, 10) : 100;
        const follow = parsed.flags.f || parsed.flags.follow || false;
        const namespace = parsed.flags.n || parsed.flags.namespace || 'prod';

        if (!name) {
          return {
            stdout: '',
            stderr: 'error: required flag --tail not specified',
            exitCode: 1,
          };
        }

        const logs = getLogsForScenario(scenario.id)
          .filter(l => l.podName === name || l.podName.includes(name))
          .slice(-tail);

        if (logs.length === 0) {
          return {
            stdout: '',
            stderr: `Error from server (NotFound): pods "${name}" not found`,
            exitCode: 1,
          };
        }

        const output = logs.map(l => formatLogEntry(l)).join('\n');
        return {
          stdout: output + (follow ? '\n[Following logs... Press Ctrl+C to stop]' : ''),
          stderr: '',
          exitCode: 0,
        };
      }

      case 'top': {
        const resource = parsed.args[1];
        const namespace = parsed.flags.n || parsed.flags.namespace || 'prod';

        if (resource === 'pods' || resource === 'pod') {
          const topData = MOCK_KUBECTL_TOP[scenario.id] || MOCK_KUBECTL_TOP['scenario-db-pool-exhaustion'] || [];
          return {
            stdout: formatTopOutput(topData),
            stderr: '',
            exitCode: 0,
          };
        }
        if (resource === 'nodes') {
          return {
            stdout: `NAME                    CPU(cores)   CPU%   MEMORY(bytes)   MEMORY%\n` +
                    `ip-10-0-1-45.ec2.internal   1240m        31%    8192Mi          52%\n` +
                    `ip-10-0-2-12.ec2.internal   980m         24%    6144Mi          39%\n` +
                    `ip-10-0-3-78.ec2.internal   1100m        27%    7168Mi          45%`,
            stderr: '',
            exitCode: 0,
          };
        }
        return {
          stdout: '',
          stderr: `error: unknown resource type: ${resource}`,
          exitCode: 1,
        };
      }

      case 'exec': {
        return {
          stdout: '',
          stderr: 'error: exec not supported in simulation. Use psql or curl directly.',
          exitCode: 1,
        };
      }

      default: {
        return {
          stdout: '',
          stderr: `error: unknown command "${subcommand}" for "kubectl"\n\nRun 'kubectl --help' for usage.`,
          exitCode: 1,
        };
      }
    }
  },

  psql: (parsed, context) => {
    const commandFlag = parsed.flags.c || parsed.flags.command;
    const query = commandFlag || parsed.args.join(' ');

    if (!query) {
      return {
        stdout: '',
        stderr: 'psql: error: no query specified. Use -c "QUERY"',
        exitCode: 1,
      };
    }

    const normalizedQuery = query.trim().toLowerCase();

    if (normalizedQuery.includes('pg_stat_activity')) {
      return {
        stdout: MOCK_PG_STAT_ACTIVITY,
        stderr: '',
        exitCode: 0,
      };
    }

    if (normalizedQuery.includes('pg_terminate_backend')) {
      return {
        stdout: ` pg_terminate_backend \n--------------------\n t\n(1 row)`,
        stderr: '',
        exitCode: 0,
      };
    }

    if (normalizedQuery.includes('select version()')) {
      return {
        stdout: `                                                    version \n-----------------------------------------------------------------------------------------------------------------\n PostgreSQL 15.4 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 11.2.0, 64-bit\n(1 row)`,
        stderr: '',
        exitCode: 0,
      };
    }

    if (normalizedQuery.includes('show max_connections')) {
      return {
        stdout: ` max_connections \n-----------------\n 200\n(1 row)`,
        stderr: '',
        exitCode: 0,
      };
    }

    return {
      stdout: '',
      stderr: `ERROR:  syntax error at or near "${query.split(' ')[0]}"\nLINE 1: ${query}`,
      exitCode: 1,
    };
  },

  curl: (parsed, context) => {
    const url = parsed.args.find(a => a.startsWith('http')) || parsed.args[parsed.args.length - 1];
    const verbose = parsed.flags.v || parsed.flags.verbose || false;
    const headOnly = parsed.flags.I || parsed.flags.head || false;
    const silent = parsed.flags.s || parsed.flags.silent || false;

    if (!url) {
      return {
        stdout: '',
        stderr: 'curl: try \'curl --help\' for more information',
        exitCode: 1,
      };
    }

    const key = Object.keys(MOCK_CURL_RESPONSES).find(k => url.includes(k));
    const response = key ? MOCK_CURL_RESPONSES[key] : MOCK_CURL_RESPONSES['default'];

    if (headOnly) {
      return {
        stdout: response.headers,
        stderr: verbose ? `* Connecting to ${url}\n* Connected to ${url} (10.96.14.21) port 80\n> HEAD /healthz HTTP/1.1\n> Host: checkout-svc.prod.svc.cluster.local\n> User-Agent: curl/7.88.1\n> Accept: */*\n< HTTP/1.1 503 Service Unavailable\n` : '',
        exitCode: 0,
      };
    }

    let stdout = '';
    if (verbose) {
      stdout += `* Connecting to ${url}\n* Connected to ${url} (10.96.14.21) port 80\n> GET /healthz HTTP/1.1\n> Host: checkout-svc.prod.svc.cluster.local\n> User-Agent: curl/7.88.1\n> Accept: */*\n<\n`;
    }
    stdout += response.headers + '\n' + response.body;

    return {
      stdout,
      stderr: '',
      exitCode: response.exitCode || 0,
    };
  },

  grep: (parsed, context) => {
    const pattern = parsed.args[0];
    const file = parsed.args[1];
    const ignoreCase = parsed.flags.i || parsed.flags['ignore-case'] || false;
    const extended = parsed.flags.E || parsed.flags['extended-regexp'] || false;

    if (!pattern) {
      return {
        stdout: '',
        stderr: 'grep: missing pattern',
        exitCode: 2,
      };
    }

    const logs = getLogsForScenario(context.scenarioId);
    const flags = (ignoreCase ? 'i' : '') + (extended ? 'E' : '');
    const regex = new RegExp(pattern, flags);

    const matches = logs
      .filter(l => regex.test(l.message))
      .slice(-100)
      .map(l => formatLogEntry(l))
      .join('\n');

    return {
      stdout: matches,
      stderr: '',
      exitCode: matches ? 0 : 1,
    };
  },

  top: (parsed, context) => {
    return {
      stdout: `top - 14:23:12 up 45 days,  3:12,  1 user,  load average: 2.45, 2.31, 2.18\n` +
              `Tasks: 234 total,   2 running, 232 sleeping,   0 stopped,   0 zombie\n` +
              `%Cpu(s): 34.2 us,  8.1 sy,  0.0 ni, 55.3 id,  2.1 wa,  0.0 hi,  0.3 si,  0.0 st\n` +
              `MiB Mem :  32768.0 total,   4096.0 free,  18432.0 used,  10240.0 buff/cache\n` +
              `MiB Swap:   4096.0 total,   4096.0 free,      0.0 used.  12288.0 avail Mem \n\n` +
              `    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND\n` +
              `   1234 postgres  20   0  8.2g   3.8g   1.2g S   12.3  11.9  45:23.12 postgres\n` +
              `   5678 root      20   0  2.1g   1.2g   0.8g S    5.2   3.8  12:45.33 java\n` +
              `   9012 root      20   0  1.5g   0.9g   0.5g S    3.1   2.8   8:12.45 node\n` +
              `  11234 root      20   0  3.2g   2.1g   1.0g S    2.8   6.5   6:33.21 analytics-sync\n` +
              `  15678 root      20   0  1.8g   1.1g   0.6g S    1.9   3.4   4:22.10 checkout-svc`,
      stderr: '',
      exitCode: 0,
    };
  },

  htop: (parsed, context) => {
    return {
      stdout: '[htop not available in simulation. Use "top" instead.]',
      stderr: '',
      exitCode: 0,
    };
  },

  history: (parsed, context) => {
    const limit = parsed.args[0] ? parseInt(parsed.args[0], 10) : commandHistory.length;
    const start = Math.max(0, commandHistory.length - limit);
    const output = commandHistory.slice(start).map((cmd, i) => `${start + i + 1}  ${cmd}`).join('\n');
    return {
      stdout: output || 'No commands in history',
      stderr: '',
      exitCode: 0,
    };
  },

  help: (parsed, context) => {
    return {
      stdout: `IncidentBench Diagnostic Shell - Supported Commands:\n\n` +
              `  kubectl     Kubernetes cluster inspection (get, describe, logs, top)\n` +
              `  psql        PostgreSQL interactive queries (-c "QUERY")\n` +
              `  curl        HTTP endpoint testing (-I, -v, --head)\n` +
              `  grep        Search logs (supports -i, -E regex)\n` +
              `  top         System process monitor\n` +
              `  htop        Interactive process viewer (alias for top)\n` +
              `  history     Show command history [limit]\n` +
              `  help        Show this help message\n` +
              `  clear       Clear terminal output\n\n` +
              `Quick Commands (click buttons or type):\n` +
              `  kubectl get pods -n prod\n` +
              `  kubectl top pods -n prod\n` +
              `  kubectl logs analytics-sync-<pod> --tail=20\n` +
              `  psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"\n` +
              `  curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz\n` +
              `  grep -i "connection" /var/log/pods/*.log\n\n` +
              `Note: This is a simulated environment. Only documented commands are supported.\n` +
              `Unrecognized commands return exit code 127.`,
      stderr: '',
      exitCode: 0,
    };
  },

  clear: (parsed, context) => {
    return {
      stdout: '__CLEAR_TERMINAL__',
      stderr: '',
      exitCode: 0,
    };
  },
};

function formatPodsStandard(pods: Pod[]): string {
  if (pods.length === 0) return 'No resources found';
  const header = 'NAME                                READY   STATUS    RESTARTS   AGE';
  const rows = pods.map(p => 
    `${p.name.padEnd(36)} ${p.ready.padEnd(7)} ${p.status.padEnd(9)} ${String(p.restarts).padEnd(10)} ${p.age}`
  );
  return [header, ...rows].join('\n');
}

function formatPodsWide(pods: Pod[]): string {
  if (pods.length === 0) return 'No resources found';
  const header = 'NAME                                READY   STATUS    RESTARTS   AGE   IP              NODE                    NOMINATED NODE   READINESS GATES';
  const rows = pods.map(p => 
    `${p.name.padEnd(36)} ${p.ready.padEnd(7)} ${p.status.padEnd(9)} ${String(p.restarts).padEnd(10)} ${p.age.padEnd(5)} ${p.ip.padEnd(15)} ${p.node.padEnd(22)} <none>           <none>`
  );
  return [header, ...rows].join('\n');
}

function formatPodDescribe(pod: Pod): string {
  return `Name:             ${pod.name}\n` +
         `Namespace:        ${pod.namespace}\n` +
         `Priority:         0\n` +
         `Service Account:  default\n` +
         `Node:             ${pod.node}/${pod.node}\n` +
         `Start Time:       ${new Date(Date.now() - parseAge(pod.age)).toISOString()}\n` +
         `Labels:           app=${pod.name.split('-')[0]}\n` +
         `                  pod-template-hash=${pod.name.split('-').pop()}\n` +
         `Annotations:      <none>\n` +
         `Status:           ${pod.status}\n` +
         `IP:               ${pod.ip}\n` +
         `IPs:\n` +
         `  IP:  ${pod.ip}\n` +
         `Containers:\n` +
         `  ${pod.name.split('-')[0]}:\n` +
         `    Container ID:   containerd://${generateContainerId()}\n` +
         `    Image:          ${pod.image}\n` +
         `    Image ID:       ${pod.image}@sha256:${generateSha()}\n` +
         `    Port:           8080/TCP\n` +
         `    Host Port:      0/TCP\n` +
         `    State:          Running\n` +
         `      Started:      ${new Date(Date.now() - parseAge(pod.age) + 60000).toISOString()}\n` +
         `    Ready:          True\n` +
         `    Restart Count:  ${pod.restarts}\n` +
         `    Limits:\n` +
         `      cpu: 500m\n` +
         `      memory: 512Mi\n` +
         `    Requests:\n` +
         `      cpu: 100m\n` +
         `      memory: 128Mi\n` +
         `    Environment:    <none>\n` +
         `    Mounts:         <none>\n` +
         `Conditions:\n` +
         `  Type              Status\n` +
         `  Initialized       True\n` +
         `  Ready             True\n` +
         `  ContainersReady   True\n` +
         `  PodScheduled      True\n` +
         `Volumes:            <none>\n` +
         `QoS Class:          Burstable\n` +
         `Node Selectors:     <none>\n` +
         `Tolerations:        node.kubernetes.io/not-ready:NoExecute op=Exists for 300s\n` +
         `                    node.kubernetes.io/unreachable:NoExecute op=Exists for 300s\n` +
         `Events:\n` +
         `  Type    Reason     Age   From               Message\n` +
         `  ----    ------     ----  ----               -------\n` +
         `  Normal  Scheduled  ${pod.age}   default-scheduler  Successfully assigned ${pod.namespace}/${pod.name} to ${pod.node}\n` +
         `  Normal  Pulled     ${pod.age}   kubelet            Container image "${pod.image}" already present on machine\n` +
         `  Normal  Created    ${pod.age}   kubelet            Created container ${pod.name.split('-')[0]}\n` +
         `  Normal  Started    ${pod.age}   kubelet            Started container ${pod.name.split('-')[0]}`;
}

function formatDeploymentDescribe(name: string): string {
  const replicas = name === 'checkout-svc' ? '10' : name === 'analytics-sync' ? '1' : '3';
  const image = name === 'checkout-svc' ? 'checkout-svc:v2.3.0' : 
                name === 'analytics-sync' ? 'analytics-sync:v2.4.1' : 'payment-gateway:v1.8.2';
  
  return `Name:                   ${name}\n` +
         `Namespace:              prod\n` +
         `CreationTimestamp:      ${new Date(Date.now() - 4 * 3600000).toISOString()}\n` +
         `Labels:                 app=${name}\n` +
         `Annotations:            deployment.kubernetes.io/revision: 3\n` +
         `Selector:               app=${name}\n` +
         `Replicas:               ${replicas} desired | ${replicas} updated | ${replicas} total | ${replicas} available | 0 unavailable\n` +
         `StrategyType:           RollingUpdate\n` +
         `MinReadySeconds:        0\n` +
         `RollingUpdateStrategy:  25% max unavailable, 25% max surge\n` +
         `Pod Template:\n` +
         `  Labels:  app=${name}\n` +
         `  Containers:\n` +
         `   ${name}:\n` +
         `    Image:        ${image}\n` +
         `    Port:         8080/TCP\n` +
         `    Host Port:    0/TCP\n` +
         `    Limits:\n` +
         `      cpu: 500m\n` +
         `      memory: 512Mi\n` +
         `    Requests:\n` +
         `      cpu: 100m\n` +
         `      memory: 128Mi\n` +
         `    Environment:  <none>\n` +
         `    Mounts:       <none>\n` +
         `  Volumes:        <none>\n` +
         `Conditions:\n` +
         `  Type           Status  Reason\n` +
         `  ----           ------  ------\n` +
         `  Available      True    MinimumReplicasAvailable\n` +
         `  Progressing    True    NewReplicaSetAvailable\n` +
         `OldReplicaSets:  <none>\n` +
         `NewReplicaSet:   ${name}-${generateHash()} (${replicas}/${replicas} replicas created)\n` +
         `Events:\n` +
         `  Type    Reason             Age   From                   Message\n` +
         `  ----    ------             ----  ----                   -------\n` +
         `  Normal  ScalingReplicaSet  18m   deployment-controller  Scaled up replica set ${name}-${generateHash()} to ${replicas}`;
}

function formatLogEntry(log: LogEntry): string {
  const time = new Date(log.timestamp).toISOString().replace('T', ' ').replace('Z', 'Z');
  return `${time} [${log.level}] ${log.message}`;
}

function formatTopOutput(data: Array<{name: string; cpu: string; memory: string}>): string {
  const header = 'NAME                                CPU(cores)   MEMORY(bytes)';
  const rows = data.map(d => 
    `${d.name.padEnd(36)} ${d.cpu.padEnd(12)} ${d.memory}`
  );
  return [header, ...rows].join('\n');
}

function parseAge(age: string): number {
  const match = age.match(/(\d+)([dhms])/);
  if (!match) return 0;
  const value = parseInt(match[1], 10);
  const unit = match[2];
  switch (unit) {
    case 'd': return value * 86400000;
    case 'h': return value * 3600000;
    case 'm': return value * 60000;
    case 's': return value * 1000;
    default: return 0;
  }
}

function generateContainerId(): string {
  return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

function generateSha(): string {
  return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

function generateHash(): string {
  return Array.from({ length: 10 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

export function executeCommand(input: string, context: CommandContext): TerminalOutput {
  const trimmed = input.trim();
  
  if (trimmed) {
    commandHistory.push(trimmed);
    if (commandHistory.length > MAX_HISTORY) {
      commandHistory.shift();
    }
  }

  const parsed = parseCommand(input);
  
  if (!parsed.command) {
    return { stdout: '', stderr: '', exitCode: 0 };
  }

  const handler = handlers[parsed.command];
  
  if (!handler) {
    return {
      stdout: '',
      stderr: `${parsed.command}: command not found`,
      exitCode: 127,
    };
  }

  try {
    return handler(parsed, context);
  } catch (error) {
    return {
      stdout: '',
      stderr: `Error executing command: ${error instanceof Error ? error.message : 'Unknown error'}`,
      exitCode: 1,
    };
  }
}

export function getCommandHistory(): string[] {
  return [...commandHistory];
}

export function clearCommandHistory(): void {
  commandHistory.length = 0;
}