import React, { useState, useRef, useEffect, useCallback } from 'react';
import { executeCommand, getCommandHistory, clearCommandHistory } from '../engine/commandParser';
import type { TerminalLine, TerminalResult, CommandExecution, AnsiSpan } from '../types/terminal';
import type { IncidentState } from '../types/incident';

interface TerminalViewProps {
  incidentState: IncidentState;
  onCommandExecute: (execution: CommandExecution) => void;
}

const PROMPT = 'sre@incident-bench:~$ ';
const MAX_HISTORY_LINES = 500;

function parseAnsiToSpans(text: string): AnsiSpan[] {
  const spans: AnsiSpan[] = [];
  const ansiRegex = /\x1b\[([0-9;]*)m/g;
  let lastIndex = 0;
  let currentStyle: AnsiSpan['style'] = {};

  const styleMap: Record<string, Partial<AnsiSpan['style']>> = {
    '0': { color: 'inherit', backgroundColor: 'inherit', bold: false, dim: false, italic: false, underline: false },
    '1': { bold: true },
    '2': { dim: true },
    '3': { italic: true },
    '4': { underline: true },
    '30': { color: '#1e1e1e' },
    '31': { color: '#ff6b6b' },
    '32': { color: '#98c379' },
    '33': { color: '#e5c07b' },
    '34': { color: '#61afef' },
    '35': { color: '#c678dd' },
    '36': { color: '#56b6c2' },
    '37': { color: '#abb2bf' },
    '90': { color: '#5c6370' },
    '91': { color: '#ff6b6b' },
    '92': { color: '#98c379' },
    '93': { color: '#e5c07b' },
    '94': { color: '#61afef' },
    '95': { color: '#c678dd' },
    '96': { color: '#56b6c2' },
    '97': { color: '#ffffff' },
    '40': { backgroundColor: '#1e1e1e' },
    '41': { backgroundColor: '#ff6b6b' },
    '42': { backgroundColor: '#98c379' },
    '43': { backgroundColor: '#e5c07b' },
    '44': { backgroundColor: '#61afef' },
    '45': { backgroundColor: '#c678dd' },
    '46': { backgroundColor: '#56b6c2' },
    '47': { backgroundColor: '#abb2bf' },
  };

  let match: RegExpExecArray | null;
  while ((match = ansiRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      spans.push({ text: text.slice(lastIndex, match.index), style: { ...currentStyle } });
    }
    const codes = match[1].split(';').filter(Boolean);
    for (const code of codes) {
      const style = styleMap[code];
      if (style) {
        currentStyle = { ...currentStyle, ...style };
      }
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    spans.push({ text: text.slice(lastIndex), style: { ...currentStyle } });
  }

  if (spans.length === 0 && text.length > 0) {
    spans.push({ text, style: {} });
  }

  return spans;
}

function renderTerminalLine(line: TerminalLine): React.ReactElement {
  const spans = parseAnsiToSpans(line.content);
  return (
    <div
      key={line.id}
      className={`terminal-line ${line.type} ${line.metadata?.pod ? 'has-metadata' : ''}`}
      data-testid={`terminal-line-${line.id}`}
    >
      {line.type === 'input' && <span className="terminal-prompt">{PROMPT}</span>}
      <span className="terminal-content">
        {spans.map((span, idx) => (
          <span
            key={idx}
            style={{
              color: span.style.color,
              backgroundColor: span.style.backgroundColor,
              fontWeight: span.style.bold ? 'bold' : 'normal',
              fontStyle: span.style.italic ? 'italic' : 'normal',
              textDecoration: span.style.underline ? 'underline' : 'none',
              opacity: span.style.dim ? 0.6 : 1,
            }}
          >
            {span.text}
          </span>
        ))}
      </span>
    </div>
  );
}

export default function TerminalView({ incidentState, onCommandExecute }: TerminalViewProps) {
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([]);
  const [currentInput, setCurrentInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [isProcessing, setIsProcessing] = useState(false);
  const terminalRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const commandHistory = getCommandHistory();

  useEffect(() => {
    clearCommandHistory();
    const welcomeLines: TerminalLine[] = [
      {
        id: 'welcome-1',
        type: 'output',
        content: '\x1b[96mIncidentBench Diagnostic Terminal v1.0.0\x1b[0m',
        timestamp: Date.now(),
      },
      {
        id: 'welcome-2',
        type: 'output',
        content: '\x1b[90mConnected to incident simulation: \x1b[93m' + incidentState.scenarioId + '\x1b[0m',
        timestamp: Date.now(),
      },
      {
        id: 'welcome-3',
        type: 'output',
        content: '\x1b[90mVirtual time: \x1b[97m' + incidentState.virtualTime + '\x1b[0m',
        timestamp: Date.now(),
      },
      {
        id: 'welcome-4',
        type: 'output',
        content: '\x1b[90mType \x1b[97mhelp\x1b[90m for available commands\x1b[0m',
        timestamp: Date.now(),
      },
      {
        id: 'welcome-5',
        type: 'output',
        content: '',
        timestamp: Date.now(),
      },
    ];
    setTerminalLines(welcomeLines);
    setHistoryIndex(commandHistory.length);
  }, [incidentState.scenarioId, incidentState.virtualTime]);

  const scrollToBottom = useCallback(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [terminalLines, scrollToBottom]);

  const addLine = useCallback((line: Omit<TerminalLine, 'id'>) => {
    const newLine: TerminalLine = {
      ...line,
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    };
    setTerminalLines((prev) => {
      const updated = [...prev, newLine];
      if (updated.length > MAX_HISTORY_LINES) {
        return updated.slice(-MAX_HISTORY_LINES);
      }
      return updated;
    });
  }, []);

  const executeCurrentCommand = useCallback(async () => {
    const trimmed = currentInput.trim();
    if (!trimmed || isProcessing) return;

    addLine({ type: 'input', content: trimmed, timestamp: Date.now() });
    setCurrentInput('');
    setHistoryIndex(commandHistory.length);
    setIsProcessing(true);

    try {
      const result: TerminalResult = await executeCommand(trimmed, incidentState);
      
      if (result.output) {
        result.output.split('\n').forEach((line) => {
          if (line) {
            addLine({
              type: result.exitCode === 0 ? 'output' : 'error',
              content: line,
              timestamp: Date.now(),
              metadata: { command: trimmed, exitCode: result.exitCode },
            });
          }
        });
      }

      const execution: CommandExecution = {
        command: trimmed,
        timestamp: Date.now(),
        virtualTime: incidentState.virtualTime,
        exitCode: result.exitCode,
        output: result.output,
        duration: result.duration,
      };
      onCommandExecute(execution);
    } catch (error) {
      addLine({
        type: 'error',
        content: `\x1b[91mError executing command: ${error instanceof Error ? error.message : 'Unknown error'}\x1b[0m`,
        timestamp: Date.now(),
      });
    } finally {
      setIsProcessing(false);
      setTimeout(scrollToBottom, 0);
    }
  }, [currentInput, isProcessing, incidentState, addLine, onCommandExecute, scrollToBottom, commandHistory.length]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'Enter':
        if (!e.shiftKey) {
          e.preventDefault();
          executeCurrentCommand();
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (commandHistory.length > 0 && historyIndex > 0) {
          const newIndex = historyIndex - 1;
          setHistoryIndex(newIndex);
          setCurrentInput(commandHistory[commandHistory.length - 1 - newIndex]);
        }
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (historyIndex < commandHistory.length - 1) {
          const newIndex = historyIndex + 1;
          setHistoryIndex(newIndex);
          setCurrentInput(commandHistory[commandHistory.length - 1 - newIndex]);
        } else {
          setHistoryIndex(commandHistory.length);
          setCurrentInput('');
        }
        break;
      case 'Tab':
        e.preventDefault();
        break;
      case 'c':
        if (e.ctrlKey) {
          e.preventDefault();
          setCurrentInput('');
          setHistoryIndex(commandHistory.length);
          addLine({ type: 'output', content: '^C', timestamp: Date.now() });
        }
        break;
      case 'l':
        if (e.ctrlKey) {
          e.preventDefault();
          handleClear();
        }
        break;
    }
  };

  const handleClear = () => {
    setTerminalLines([]);
    addLine({ type: 'output', content: '\x1b[96mTerminal cleared\x1b[0m', timestamp: Date.now() });
    addLine({ type: 'output', content: '', timestamp: Date.now() });
  };

  const injectQuickCommand = (command: string) => {
    setCurrentInput(command);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const quickCommands = [
    { id: 'kubectl-pods', label: 'kubectl get pods', command: 'kubectl get pods -n prod', testId: 'quick-cmd-kubectl-pods' },
    { id: 'kubectl-top', label: 'kubectl top pods', command: 'kubectl top pods -n prod', testId: 'quick-cmd-kubectl-top' },
    { id: 'psql-stat', label: 'psql pg_stat_activity', command: 'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"', testId: 'quick-cmd-psql-stat' },
    { id: 'curl-health', label: 'curl health check', command: 'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz', testId: 'quick-cmd-curl-health' },
  ];

  return (
    <div className="terminal-view" data-testid="terminal-view">
      <div className="terminal-header">
        <div className="terminal-title">
          <span className="terminal-icon">▢</span>
          <span>Diagnostic Shell</span>
          <span className="terminal-status">{isProcessing ? '● Processing' : '● Ready'}</span>
        </div>
        <button
          className="terminal-clear-btn"
          data-testid="terminal-clear-btn"
          onClick={handleClear}
          title="Clear terminal (Ctrl+L)"
        >
          Clear
        </button>
      </div>

      <div
        className="terminal-output-window"
        data-testid="terminal-output-window"
        ref={terminalRef}
        role="log"
        aria-live="polite"
        aria-label="Terminal output"
      >
        {terminalLines.map(renderTerminalLine)}
        <div className="terminal-cursor-line" aria-hidden="true">
          <span className="terminal-prompt">{PROMPT}</span>
          <span className="terminal-cursor" aria-hidden="true">█</span>
        </div>
      </div>

      <div className="terminal-quick-commands" role="toolbar" aria-label="Quick commands">
        {quickCommands.map((cmd) => (
          <button
            key={cmd.id}
            className="quick-command-btn"
            data-testid={cmd.testId}
            onClick={() => injectQuickCommand(cmd.command)}
            title={cmd.command}
            disabled={isProcessing}
          >
            {cmd.label}
          </button>
        ))}
      </div>

      <div className="terminal-input-line">
        <span className="terminal-prompt" aria-hidden="true">{PROMPT}</span>
        <input
          ref={inputRef}
          className="terminal-command-input"
          data-testid="terminal-command-input"
          type="text"
          value={currentInput}
          onChange={(e) => setCurrentInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter command (kubectl, psql, curl, grep, top, history, help)..."
          disabled={isProcessing}
          autoComplete="off"
          spellCheck={false}
          aria-label="Terminal command input"
        />
      </div>

      <style jsx>{`
        .terminal-view {
          display: flex;
          flex-direction: column;
          height: 100%;
          background: #1e1e1e;
          color: #abb2bf;
          font-family: 'JetBrains Mono', 'Fira Code', 'Monaco', 'Consolas', monospace;
          font-size: 13px;
          line-height: 1.6;
          border: 1px solid #3c3f41;
          border-radius: 4px;
          overflow: hidden;
        }

        .terminal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 8px 12px;
          background: #252526;
          border-bottom: 1px solid #3c3f41;
        }

        .terminal-title {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .terminal-icon {
          color: #e5c07b;
        }

        .terminal-status {
          font-size: 11px;
          padding: 2px 6px;
          border-radius: 3px;
          background: #3c3f41;
          color: #98c379;
        }

        .terminal-status:has-text("Processing") {
          color: #e5c07b;
        }

        .terminal-clear-btn {
          padding: 4px 10px;
          font-size: 11px;
          background: #3c3f41;
          color: #abb2bf;
          border: 1px solid #4b4e52;
          border-radius: 3px;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .terminal-clear-btn:hover {
          background: #4b4e52;
          border-color: #5c6370;
        }

        .terminal-output-window {
          flex: 1;
          overflow-y: auto;
          padding: 12px;
          min-height: 200px;
        }

        .terminal-line {
          margin-bottom: 2px;
          white-space: pre-wrap;
          word-break: break-word;
        }

        .terminal-line.input {
          color: #abb2bf;
        }

        .terminal-line.error {
          color: #ff6b6b;
        }

        .terminal-prompt {
          color: #61afef;
          font-weight: 500;
          user-select: none;
        }

        .terminal-content {
          user-select: text;
        }

        .terminal-cursor-line {
          display: flex;
          align-items: baseline;
          min-height: 22px;
        }

        .terminal-cursor {
          display: inline-block;
          width: 8px;
          height: 18px;
          background: #abb2bf;
          animation: blink 1s infinite;
          margin-left: 2px;
          vertical-align: text-bottom;
        }

        @keyframes blink {
          0%, 50% { opacity: 1; }
          51%, 100% { opacity: 0; }
        }

        .terminal-quick-commands {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          padding: 8px 12px;
          background: #252526;
          border-top: 1px solid #3c3f41;
          border-bottom: 1px solid #3c3f41;
        }

        .quick-command-btn {
          padding: 4px 10px;
          font-size: 11px;
          font-family: inherit;
          background: #3c3f41;
          color: #abb2bf;
          border: 1px solid #4b4e52;
          border-radius: 3px;
          cursor: pointer;
          transition: all 0.15s ease;
          white-space: nowrap;
        }

        .quick-command-btn:hover:not(:disabled) {
          background: #4b4e52;
          border-color: #61afef;
          color: #61afef;
        }

        .quick-command-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .terminal-input-line {
          display: flex;
          align-items: center;
          padding: 8px 12px;
          background: #1e1e1e;
        }

        .terminal-command-input {
          flex: 1;
          background: transparent;
          border: none;
          outline: none;
          color: #abb2bf;
          font-family: inherit;
          font-size: 13px;
          line-height: 1.6;
          padding: 0;
          margin-left: 8px;
        }

        .terminal-command-input::placeholder {
          color: #5c6370;
        }

        .terminal-command-input:disabled {
          color: #5c6370;
        }

        ::-webkit-scrollbar {
          width: 8px;
        }

        ::-webkit-scrollbar-track {
          background: #1e1e1e;
        }

        ::-webkit-scrollbar-thumb {
          background: #3c3f41;
          border-radius: 4px;
        }

        ::-webkit-scrollbar-thumb:hover {
          background: #4b4e52;
        }

        @media (max-width: 768px) {
          .terminal-quick-commands {
            overflow-x: auto;
            flex-wrap: nowrap;
            padding-bottom: 12px;
          }
        }
      `}</style>
    </div>
  );
}