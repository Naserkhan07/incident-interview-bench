import React, { useState, useRef, useEffect, useCallback } from 'react';
import { executeCommand, getCommandHistory, clearCommandHistory } from '../engine/commandParser';
import type { CommandContext, TerminalLine } from '../types/terminal';
import type { IncidentState } from '../types/incident';

interface QuickCmd {
  label: string;
  command: string;
  testId?: string;
}

interface TerminalViewProps {
  incidentState?: IncidentState;
  history?: TerminalLine[];
  inputValue?: string;
  onInputChange?: (value: string) => void;
  onSubmit?: (e: React.FormEvent) => void;
  onClear?: () => void;
  onCommandExecute?: (command: string, exitCode: number) => void;
  dataTestId?: string;
  inputTestId?: string;
  clearTestId?: string;
  quickCommands?: QuickCmd[];
}

const DEFAULT_QUICK_COMMANDS: QuickCmd[] = [
  { label: 'kubectl get pods', command: 'kubectl get pods -n prod', testId: 'quick-cmd-kubectl-pods' },
  { label: 'kubectl top pods', command: 'kubectl top pods -n prod', testId: 'quick-cmd-kubectl-top' },
  { label: 'psql pg_stat_activity', command: 'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"', testId: 'quick-cmd-psql-stat' },
  { label: 'curl healthz', command: 'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz', testId: 'quick-cmd-curl-health' },
];

export default function TerminalView({
  incidentState,
  history,
  inputValue,
  onInputChange,
  onSubmit,
  onClear,
  onCommandExecute,
  dataTestId = 'terminal-output-window',
  inputTestId = 'terminal-command-input',
  clearTestId = 'terminal-clear-btn',
  quickCommands = DEFAULT_QUICK_COMMANDS,
}: TerminalViewProps): React.ReactElement {
  const [localInput, setLocalInput] = useState('');
  const [localOutput, setLocalOutput] = useState<Array<{ id: string; text: string; isError?: boolean }>>([
    { id: 'boot-1', text: 'IncidentBench Diagnostic Shell ready. Type "help" for commands.' },
  ]);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const currentInput = inputValue !== undefined ? inputValue : localInput;

  const setInput = useCallback((val: string) => {
    if (onInputChange) onInputChange(val);
    else setLocalInput(val);
  }, [onInputChange]);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [localOutput, history]);

  const runCommand = useCallback((rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;

    if (trimmed === 'clear') {
      clearCommandHistory();
      setLocalOutput([]);
      onClear?.();
      return;
    }

    const ctx: CommandContext = {
      cwd: '/home/sre',
      env: {
        SCENARIO_ID: incidentState?.scenarioId ?? 'scenario-db-pool-exhaustion',
      },
      history: getCommandHistory(),
      historyIndex: cmdHistory.length,
    };

    const res = executeCommand(trimmed, ctx);
    const entries: Array<{ id: string; text: string; isError?: boolean }> = [
      { id: `${Date.now()}-in`, text: `sre@incident-bench:~$ ${trimmed}` },
    ];
    if (res.stdout) entries.push({ id: `${Date.now()}-out`, text: res.stdout });
    if (res.stderr) entries.push({ id: `${Date.now()}-err`, text: res.stderr, isError: true });

    setLocalOutput((prev) => [...prev, ...entries].slice(-500));
    setCmdHistory((prev) => [...prev, trimmed].slice(-100));
    setHistoryIdx(-1);
    onCommandExecute?.(trimmed, res.exitCode);
  }, [cmdHistory.length, incidentState?.scenarioId, onClear, onCommandExecute]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmit) {
      onSubmit(e);
      return;
    }
    runCommand(currentInput);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      const next = historyIdx === -1 ? cmdHistory.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(next);
      setInput(cmdHistory[next]);
    } else if (e.key === 'ArrowDown' && historyIdx !== -1) {
      e.preventDefault();
      const next = historyIdx + 1;
      if (next >= cmdHistory.length) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        setHistoryIdx(next);
        setInput(cmdHistory[next]);
      }
    }
  };

  return (
    <div className="terminal-view flex flex-col h-full bg-slate-950 text-slate-100 font-mono text-xs" data-testid="terminal-view">
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800">
        <span className="text-slate-300 font-semibold">Diagnostic Shell</span>
        <button
          type="button"
          data-testid={clearTestId}
          onClick={() => {
            clearCommandHistory();
            setLocalOutput([]);
            onClear?.();
          }}
          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
        >
          Clear
        </button>
      </div>

      <div
        ref={outputRef}
        data-testid={dataTestId}
        className="flex-1 overflow-y-auto p-3 space-y-1 whitespace-pre-wrap break-words"
        role="log"
        aria-live="polite"
      >
        {history && history.length > 0
          ? history.map((line) => (
              <div key={line.id} className={line.type === 'stderr' ? 'text-red-400' : 'text-slate-200'}>
                {line.raw ?? line.spans.map((s) => s.text).join('')}
              </div>
            ))
          : localOutput.map((line) => (
              <div key={line.id} className={line.isError ? 'text-red-400' : 'text-slate-200'}>
                {line.text}
              </div>
            ))}
      </div>

      <div className="flex flex-wrap gap-1.5 px-3 py-2 bg-slate-900/80 border-t border-slate-800">
        {quickCommands.map((qc) => (
          <button
            key={qc.command}
            type="button"
            data-testid={qc.testId}
            onClick={() => {
              setInput(qc.command);
              inputRef.current?.focus();
            }}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700"
          >
            {qc.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleFormSubmit} className="flex items-center gap-2 px-3 py-2 bg-slate-900 border-t border-slate-800">
        <span className="text-emerald-400 select-none">sre@incident-bench:~$</span>
        <input
          ref={inputRef}
          type="text"
          data-testid={inputTestId}
          value={currentInput}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter command (kubectl, psql, curl, history, help, clear)..."
          className="flex-1 bg-transparent text-slate-100 outline-none"
          autoComplete="off"
          spellCheck={false}
        />
      </form>
    </div>
  );
}