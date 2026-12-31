import React, { useEffect, useRef, useState } from 'react';
import { executeCommand } from '../engine/commandParser';
import type { AnsiSpan, CommandContext, TerminalLine } from '../types/terminal';

function createLine(
  type: TerminalLine['type'],
  text: string,
  timestamp = 0
): TerminalLine {
  const span: AnsiSpan = { text, colors: [] };
  return {
    id: crypto.randomUUID(),
    type,
    timestamp,
    spans: [span],
    raw: text,
  };
}

export interface TerminalViewProps {
  className?: string;
  'data-testid'?: string;
  state?: unknown;
  dispatch?: (action: unknown) => void;
  applyMitigation?: (...args: unknown[]) => void;
  recordAuditEvent?: (...args: unknown[]) => void;
}

export function TerminalView({
  className,
  'data-testid': dataTestId = 'terminal-view',
}: TerminalViewProps = {}) {
  const [lines, setLines] = useState<TerminalLine[]>([
    createLine('system', 'Incident terminal ready. Type "help" for available commands.'),
  ]);
  const [input, setInput] = useState('');
  const [context, setContext] = useState<CommandContext>({
    cwd: '/',
    env: {},
    history: [],
    historyIndex: -1,
  });
  const [isExecuting, setIsExecuting] = useState(false);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [lines]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const runCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    const commandLine = createLine('command', `$ ${trimmed}`);
    setLines((previous) => [...previous, commandLine]);
    setIsExecuting(true);

    const nextContext: CommandContext = {
      ...context,
      history: [...context.history, trimmed],
      historyIndex: -1,
    };

    try {
      const result: any = await Promise.resolve(executeCommand(trimmed, nextContext));
      const stdout = Array.isArray(result?.stdout)
        ? result.stdout
        : Array.isArray(result?.output)
        ? result.output
        : Array.isArray(result?.lines)
        ? result.lines
        : [];
      const stderr = Array.isArray(result?.stderr) ? result.stderr : [];
      const outputLines: TerminalLine[] = [...stdout, ...stderr];

      if (outputLines.length === 0) {
        setLines((previous) => [...previous, createLine('stdout', '')]);
      } else {
        setLines((previous) => [...previous, ...outputLines]);
      }

      if (result?.context && typeof result.context === 'object') {
        setContext(result.context as CommandContext);
      } else {
        setContext(nextContext);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLines((previous) => [...previous, createLine('stderr', message)]);
      setContext(nextContext);
    } finally {
      setIsExecuting(false);
      setInput('');
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void runCommand(input);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setContext((previous) => {
        if (previous.history.length === 0) return previous;
        const nextIndex = Math.min(
          previous.historyIndex + 1,
          previous.history.length - 1
        );
        const command = previous.history[previous.history.length - 1 - nextIndex];
        if (command !== undefined) setInput(command);
        return { ...previous, historyIndex: nextIndex };
      });
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setContext((previous) => {
        const nextIndex = Math.max(previous.historyIndex - 1, -1);
        if (nextIndex === -1) {
          setInput('');
        } else {
          const command = previous.history[previous.history.length - 1 - nextIndex];
          if (command !== undefined) setInput(command);
        }
        return { ...previous, historyIndex: nextIndex };
      });
    }
  };

  return (
    <section
      className={className ? `terminal-view ${className}` : 'terminal-view'}
      data-testid={dataTestId}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: '#0b1020',
        color: '#d7e3ff',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: '13px',
      }}
    >
      <div
        ref={outputRef}
        data-testid="terminal-output"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '12px',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {lines.map((line) => (
          <div
            key={line.id}
            data-testid={`terminal-line-${line.id}`}
            style={{
              color:
                line.type === 'stderr'
                  ? '#ff7b7b'
                  : line.type === 'command'
                  ? '#7dd3fc'
                  : line.type === 'system'
                  ? '#a7f3d0'
                  : '#d7e3ff',
              marginBottom: '2px',
            }}
          >
            {line.spans.map((span, index) => (
              <span key={index}>{span.text}</span>
            ))}
          </div>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 12px',
          borderTop: '1px solid rgba(255, 255, 255, 0.12)',
          background: 'rgba(0, 0, 0, 0.25)',
        }}
      >
        <span style={{ color: '#7dd3fc' }}>$</span>
        <input
          ref={inputRef}
          data-testid="terminal-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isExecuting}
          spellCheck={false}
          autoComplete="off"
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            color: '#d7e3ff',
            fontFamily: 'inherit',
            fontSize: 'inherit',
          }}
        />
      </div>
    </section>
  );
}

export default TerminalView;