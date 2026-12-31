export type AnsiColor =
  | 'reset'
  | 'bold'
  | 'dim'
  | 'italic'
  | 'underline'
  | 'blink'
  | 'inverse'
  | 'hidden'
  | 'strikethrough'
  | 'black'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'gray'
  | 'bgBlack'
  | 'bgRed'
  | 'bgGreen'
  | 'bgYellow'
  | 'bgBlue'
  | 'bgMagenta'
  | 'bgCyan'
  | 'bgWhite';

export interface AnsiSpan {
  text: string;
  colors: AnsiColor[];
}

export type TerminalLineType = 'stdout' | 'stderr' | 'prompt' | 'command' | 'system';

export interface TerminalLine {
  id: string;
  type: TerminalLineType;
  timestamp: number;
  spans: AnsiSpan[];
  raw?: string;
}

export interface CommandContext {
  cwd: string;
  env: Record<string, string>;
  history: string[];
  historyIndex: number;
}

export interface ParsedCommand {
  binary: string;
  args: string[];
  flags: Record<string, string | boolean>;
  raw: string;
}

export type SupportedBinary =
  | 'kubectl'
  | 'psql'
  | 'curl'
  | 'grep'
  | 'top'
  | 'htop'
  | 'history'
  | 'help'
  | 'clear'
  | 'exit';

export interface CommandDefinition {
  binary: SupportedBinary;
  description: string;
  usage: string;
  examples: string[];
  subcommands?: Record<string, CommandDefinition>;
  flags?: Record<string, { description: string; takesValue: boolean }>;
}

export interface TerminalResult {
  exitCode: number;
  stdout: TerminalLine[];
  stderr: TerminalLine[];
  durationMs: number;
  command: ParsedCommand;
}

export interface CommandExecution {
  command: ParsedCommand;
  startTime: number;
  resolve: (result: TerminalResult) => void;
  reject: (error: Error) => void;
}

export interface TerminalState {
  lines: TerminalLine[];
  currentInput: string;
  cursorPosition: number;
  context: CommandContext;
  isExecuting: boolean;
  pendingExecution: CommandExecution | null;
}

export interface QuickCommand {
  id: string;
  label: string;
  command: string;
  description: string;
  testId: string;
}

export const QUICK_COMMANDS: readonly QuickCommand[] = [
  {
    id: 'kubectl-pods',
    label: 'kubectl get pods',
    command: 'kubectl get pods -n prod',
    description: 'List all pods in production namespace',
    testId: 'quick-cmd-kubectl-pods',
  },
  {
    id: 'kubectl-top',
    label: 'kubectl top pods',
    command: 'kubectl top pods -n prod',
    description: 'Show resource usage for pods',
    testId: 'quick-cmd-kubectl-top',
  },
  {
    id: 'psql-stat',
    label: 'psql pg_stat_activity',
    command: 'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"',
    description: 'Check database connection pool state',
    testId: 'quick-cmd-psql-stat',
  },
  {
    id: 'curl-health',
    label: 'curl health check',
    command: 'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz',
    description: 'Check checkout service health endpoint',
    testId: 'quick-cmd-curl-health',
  },
] as const;

export const SUPPORTED_BINARIES: readonly SupportedBinary[] = [
  'kubectl',
  'psql',
  'curl',
  'grep',
  'top',
  'htop',
  'history',
  'help',
  'clear',
  'exit',
] as const;

export const COMMAND_DEFINITIONS: Record<SupportedBinary, CommandDefinition> = {
  kubectl: {
    binary: 'kubectl',
    description: 'Kubernetes command-line tool',
    usage: 'kubectl <command> [args...]',
    examples: [
      'kubectl get pods -n prod',
      'kubectl top pods -n prod',
      'kubectl logs analytics-sync-64d858564-9w21q --tail=20',
      'kubectl describe pod checkout-svc-78f94d4d5-a1b2c',
    ],
    subcommands: {
      get: {
        binary: 'kubectl',
        description: 'Display resources',
        usage: 'kubectl get <resource> [flags]',
        examples: ['kubectl get pods -n prod', 'kubectl get svc -n prod'],
        flags: {
          '-n': { description: 'Namespace', takesValue: true },
          '--namespace': { description: 'Namespace', takesValue: true },
          '-o': { description: 'Output format', takesValue: true },
          '--tail': { description: 'Lines of logs', takesValue: true },
        },
      },
      top: {
        binary: 'kubectl',
        description: 'Display resource usage',
        usage: 'kubectl top <resource> [flags]',
        examples: ['kubectl top pods -n prod', 'kubectl top nodes'],
        flags: {
          '-n': { description: 'Namespace', takesValue: true },
          '--namespace': { description: 'Namespace', takesValue: true },
        },
      },
      logs: {
        binary: 'kubectl',
        description: 'Print pod logs',
        usage: 'kubectl logs <pod> [flags]',
        examples: ['kubectl logs analytics-sync-64d858564-9w21q --tail=20'],
        flags: {
          '-n': { description: 'Namespace', takesValue: true },
          '--namespace': { description: 'Namespace', takesValue: true },
          '--tail': { description: 'Lines from end', takesValue: true },
          '-f': { description: 'Follow logs', takesValue: false },
          '--follow': { description: 'Follow logs', takesValue: false },
        },
      },
      describe: {
        binary: 'kubectl',
        description: 'Show resource details',
        usage: 'kubectl describe <resource> <name> [flags]',
        examples: ['kubectl describe pod checkout-svc-78f94d4d5-a1b2c'],
        flags: {
          '-n': { description: 'Namespace', takesValue: true },
          '--namespace': { description: 'Namespace', takesValue: true },
        },
      },
    },
    flags: {},
  },
  psql: {
    binary: 'psql',
    description: 'PostgreSQL interactive terminal',
    usage: 'psql [flags] [-c command]',
    examples: [
      'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"',
      'psql -c "SELECT pid, query, state, query_start FROM pg_stat_activity WHERE state = \'idle in transaction\';"',
    ],
    flags: {
      '-c': { description: 'Execute command', takesValue: true },
      '-h': { description: 'Host', takesValue: true },
      '-p': { description: 'Port', takesValue: true },
      '-U': { description: 'Username', takesValue: true },
      '-d': { description: 'Database', takesValue: true },
    },
  },
  curl: {
    binary: 'curl',
    description: 'Transfer data from or to a server',
    usage: 'curl [flags] <url>',
    examples: [
      'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz',
      'curl -s http://api-gateway.prod.svc.cluster.local/metrics',
    ],
    flags: {
      '-I': { description: 'HEAD request only', takesValue: false },
      '--head': { description: 'HEAD request only', takesValue: false },
      '-v': { description: 'Verbose', takesValue: false },
      '--verbose': { description: 'Verbose', takesValue: false },
      '-s': { description: 'Silent', takesValue: false },
      '--silent': { description: 'Silent', takesValue: false },
      '-H': { description: 'Header', takesValue: true },
      '--header': { description: 'Header', takesValue: true },
      '-X': { description: 'HTTP method', takesValue: true },
      '--request': { description: 'HTTP method', takesValue: true },
      '-d': { description: 'POST data', takesValue: true },
      '--data': { description: 'POST data', takesValue: true },
      '--max-time': { description: 'Timeout seconds', takesValue: true },
      '--connect-timeout': { description: 'Connect timeout', takesValue: true },
    },
  },
  grep: {
    binary: 'grep',
    description: 'Search text using patterns',
    usage: 'grep [flags] <pattern> [file...]',
    examples: ['grep -i "error" /var/log/app.log', 'grep -E "PG::ConnectionBad|pool exhausted"'],
    flags: {
      '-i': { description: 'Case insensitive', takesValue: false },
      '--ignore-case': { description: 'Case insensitive', takesValue: false },
      '-E': { description: 'Extended regex', takesValue: false },
      '--extended-regexp': { description: 'Extended regex', takesValue: false },
      '-v': { description: 'Invert match', takesValue: false },
      '--invert-match': { description: 'Invert match', takesValue: false },
      '-n': { description: 'Line numbers', takesValue: false },
      '--line-number': { description: 'Line numbers', takesValue: false },
      '-A': { description: 'After context', takesValue: true },
      '--after-context': { description: 'After context', takesValue: true },
      '-B': { description: 'Before context', takesValue: true },
      '--before-context': { description: 'Before context', takesValue: true },
      '-C': { description: 'Context lines', takesValue: true },
      '--context': { description: 'Context lines', takesValue: true },
    },
  },
  top: {
    binary: 'top',
    description: 'Display Linux processes',
    usage: 'top [flags]',
    examples: ['top', 'top -b -n 1'],
    flags: {
      '-b': { description: 'Batch mode', takesValue: false },
      '-n': { description: 'Iterations', takesValue: true },
      '-d': { description: 'Delay seconds', takesValue: true },
    },
  },
  htop: {
    binary: 'htop',
    description: 'Interactive process viewer',
    usage: 'htop [flags]',
    examples: ['htop'],
    flags: {},
  },
  history: {
    binary: 'history',
    description: 'Show command history',
    usage: 'history [n]',
    examples: ['history', 'history 20'],
    flags: {},
  },
  help: {
    binary: 'help',
    description: 'Show available commands',
    usage: 'help [command]',
    examples: ['help', 'help kubectl'],
    flags: {},
  },
  clear: {
    binary: 'clear',
    description: 'Clear terminal screen',
    usage: 'clear',
    examples: ['clear'],
    flags: {},
  },
  exit: {
    binary: 'exit',
    description: 'Exit terminal',
    usage: 'exit',
    examples: ['exit'],
    flags: {},
  },
};

export function createTerminalLine(
  type: TerminalLineType,
  spans: AnsiSpan[],
  raw?: string
): TerminalLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    type,
    timestamp: Date.now(),
    spans,
    raw,
  };
}

export function createAnsiSpan(text: string, colors: AnsiColor[] = []): AnsiSpan {
  return { text, colors };
}

export function createResult(
  exitCode: number,
  stdout: TerminalLine[],
  stderr: TerminalLine[],
  durationMs: number,
  command: ParsedCommand
): TerminalResult {
  return { exitCode, stdout, stderr, durationMs, command };
}

export function parseCommand(input: string): ParsedCommand {
  const trimmed = input.trim();
  if (!trimmed) {
    return { binary: '', args: [], flags: {}, raw: input };
  }

  const parts = trimmed.split(/\s+/);
  const binary = parts[0] as SupportedBinary;
  const args: string[] = [];
  const flags: Record<string, string | boolean> = {};

  let i = 1;
  while (i < parts.length) {
    const part = parts[i];
    if (part.startsWith('--')) {
      const eqIndex = part.indexOf('=');
      if (eqIndex > 0) {
        flags[part.slice(2, eqIndex)] = part.slice(eqIndex + 1);
      } else if (i + 1 < parts.length && !parts[i + 1].startsWith('-')) {
        flags[part.slice(2)] = parts[++i];
      } else {
        flags[part.slice(2)] = true;
      }
    } else if (part.startsWith('-') && part.length > 1) {
      for (let j = 1; j < part.length; j++) {
        const flag = part[j];
        if (j === part.length - 1 && i + 1 < parts.length && !parts[i + 1].startsWith('-')) {
          flags[flag] = parts[++i];
          break;
        } else {
          flags[flag] = true;
        }
      }
    } else {
      args.push(part);
    }
    i++;
  }

  return { binary, args, flags, raw: input };
}