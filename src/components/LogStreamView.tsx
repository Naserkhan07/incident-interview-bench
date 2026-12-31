import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { LogEntry, Severity } from '../types/incident';
import { getFilteredLogs } from '../engine/simulationEngine';
import { useSimulation } from '../hooks/useSimulation';

const SEVERITY_COLORS: Record<Severity, string> = {
  INFO: 'text-blue-400',
  WARN: 'text-yellow-400',
  ERROR: 'text-red-400',
  FATAL: 'text-red-600 bg-red-900/30',
};

const SEVERITY_BADGE_COLORS: Record<Severity, string> = {
  INFO: 'bg-blue-900/30 text-blue-300 border-blue-700',
  WARN: 'bg-yellow-900/30 text-yellow-300 border-yellow-700',
  ERROR: 'bg-red-900/30 text-red-300 border-red-700',
  FATAL: 'bg-red-900/50 text-red-200 border-red-600',
};

const SEVERITY_OPTIONS: { value: Severity; label: string }[] = [
  { value: 'INFO', label: 'INFO' },
  { value: 'WARN', label: 'WARN' },
  { value: 'ERROR', label: 'ERROR' },
  { value: 'FATAL', label: 'FATAL' },
];

export default function LogStreamView(): React.ReactElement {
  const { state, dispatch } = useSimulation();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedService, setSelectedService] = useState<string>('all');
  const [selectedLevels, setSelectedLevels] = useState<Severity[]>(['INFO', 'WARN', 'ERROR', 'FATAL']);
  const [autoScroll, setAutoScroll] = useState(true);
  const [regexError, setRegexError] = useState<string | null>(null);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const previousLogCount = useRef(0);

  const services = useMemo(() => {
    const serviceSet = new Set<string>();
    state.logs.forEach(log => serviceSet.add(log.service));
    return Array.from(serviceSet).sort();
  }, [state.logs]);

  const filteredLogs = useMemo(() => {
    try {
      const result = getFilteredLogs(state.logs, {
        searchQuery,
        service: selectedService === 'all' ? undefined : selectedService,
        levels: selectedLevels.length === 4 ? undefined : selectedLevels,
      });
      setRegexError(null);
      return result;
    } catch (error) {
      if (error instanceof SyntaxError) {
        setRegexError('Invalid regex pattern. Falling back to literal search.');
        const result = getFilteredLogs(state.logs, {
          searchQuery,
          service: selectedService === 'all' ? undefined : selectedService,
          levels: selectedLevels.length === 4 ? undefined : selectedLevels,
          useLiteralSearch: true,
        });
        return result;
      }
      throw error;
    }
  }, [state.logs, searchQuery, selectedService, selectedLevels]);

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
    previousLogCount.current = filteredLogs.length;
  }, [filteredLogs.length, autoScroll]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
  }, []);

  const handleServiceChange = useCallback((value: string) => {
    setSelectedService(value);
  }, []);

  const handleLevelToggle = useCallback((level: Severity) => {
    setSelectedLevels(prev => 
      prev.includes(level) 
        ? prev.filter(l => l !== level) 
        : [...prev, level].sort((a, b) => SEVERITY_OPTIONS.findIndex(o => o.value === a) - SEVERITY_OPTIONS.findIndex(o => o.value === b))
    );
  }, []);

  const handleAutoScrollToggle = useCallback(() => {
    setAutoScroll(prev => !prev);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setSearchQuery('');
    }
  }, []);

  const formatTimestamp = (ts: string) => {
    const date = new Date(ts);
    return date.toLocaleTimeString('en-US', { 
      hour12: false, 
      hour: '2-digit', 
      minute: '2-digit', 
      second: '2-digit',
      fractionalSecondDigits: 3 
    });
  };

  const getSeverityIcon = (severity: Severity) => {
    switch (severity) {
      case 'INFO': return 'ℹ';
      case 'WARN': return '⚠';
      case 'ERROR': return '✖';
      case 'FATAL': return '☠';
    }
  };

  return (
    <div className="flex flex-col h-full bg-gray-950 text-gray-100 font-mono text-xs" data-testid="log-stream-container">
      <div className="flex flex-col sm:flex-row gap-3 p-3 border-b border-gray-800 bg-gray-900/50">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            placeholder="Search logs (regex supported)..."
            value={searchQuery}
            onChange={e => handleSearchChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-transparent"
            data-testid="log-search-input"
            aria-label="Search logs"
          />
          {regexError && (
            <div className="absolute bottom-full left-0 right-0 mb-1 px-2 py-1 bg-yellow-900/90 border border-yellow-700 rounded text-yellow-200 text-xs">
              {regexError}
            </div>
          )}
        </div>
        
        <div className="flex items-center gap-2">
          <select
            value={selectedService}
            onChange={e => handleServiceChange(e.target.value)}
            className="px-3 py-2 bg-gray-800 border border-gray-700 rounded text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-transparent"
            data-testid="log-service-filter-dropdown"
            aria-label="Filter by service"
          >
            <option value="all">All Services</option>
            {services.map(service => (
              <option key={service} value={service}>{service}</option>
            ))}
          </select>
          
          <div className="relative" data-testid="log-level-filter-selector">
            <button
              type="button"
              className="px-3 py-2 bg-gray-800 border border-gray-700 rounded text-gray-100 hover:border-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-transparent flex items-center gap-1"
              aria-haspopup="listbox"
              aria-label="Filter by log level"
            >
              <span className="flex items-center gap-1">
                {selectedLevels.map(l => (
                  <span key={l} className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${SEVERITY_BADGE_COLORS[l]}`}>
                    {l}
                  </span>
                ))}
              </span>
              <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            <div className="absolute right-0 top-full mt-1 z-10 bg-gray-800 border border-gray-700 rounded shadow-lg min-w-[160px] py-1">
              {SEVERITY_OPTIONS.map(({ value, label }) => (
                <label key={value} className="flex items-center gap-2 px-3 py-2 hover:bg-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedLevels.includes(value)}
                    onChange={() => handleLevelToggle(value)}
                    className="w-4 h-4 text-blue-500 border-gray-600 rounded focus:ring-blue-500"
                  />
                  <span className={`flex items-center gap-2 ${SEVERITY_COLORS[value]}`}>
                    <span>{getSeverityIcon(value)}</span>
                    <span>{label}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          
          <button
            onClick={handleAutoScrollToggle}
            className={`px-3 py-2 rounded text-gray-100 transition-colors flex items-center gap-1.5 ${
              autoScroll 
                ? 'bg-blue-600/80 hover:bg-blue-600 text-white' 
                : 'bg-gray-800 hover:bg-gray-700 border border-gray-700'
            }`}
            data-testid="log-autoscroll-toggle-btn"
            aria-pressed={autoScroll}
            title={autoScroll ? 'Disable auto-scroll' : 'Enable auto-scroll'}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
            <span className="hidden sm:inline">Auto</span>
          </button>
        </div>
      </div>

      <div
        ref={logContainerRef}
        className="flex-1 overflow-y-auto p-3 space-y-1"
        data-testid="log-stream-view-container"
        role="log"
        aria-live="polite"
        aria-label="Log stream"
      >
        {filteredLogs.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-500">
            <p>No logs match current filters</p>
          </div>
        ) : (
          filteredLogs.map((log, index) => (
            <LogEntryRow 
              key={`${log.timestamp}-${log.traceId}-${index}`}
              log={log}
              index={index}
            />
          ))
        )}
      </div>

      <div className="px-3 py-2 border-t border-gray-800 bg-gray-900/50 text-xs text-gray-500 flex items-center justify-between">
        <span>Showing {filteredLogs.length} of {state.logs.length} log entries</span>
        <span>T+{state.clock.formatted}</span>
      </div>
    </div>
  );
}

interface LogEntryRowProps {
  log: LogEntry;
  index: number;
}

function LogEntryRow({ log, index }: LogEntryRowProps): React.ReactElement {
  const severityColor = SEVERITY_COLORS[log.severity];
  const badgeColor = SEVERITY_BADGE_COLORS[log.severity];
  const icon = getSeverityIcon(log.severity);

  return (
    <div
      className={`grid grid-cols-[auto_auto_1fr] gap-3 px-2 py-1.5 rounded hover:bg-gray-800/50 transition-colors border-l-2 ${log.severity === 'FATAL' ? 'border-red-600' : 'border-transparent'}`}
      data-testid={`log-entry-row-${index}`}
      role="listitem"
    >
      <div className="text-gray-500 whitespace-nowrap font-mono text-[11px] leading-none pt-0.5">
        {formatTimestamp(log.timestamp)}
      </div>
      
      <div className="flex items-center gap-2">
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${badgeColor} whitespace-nowrap flex items-center gap-1`}>
          <span>{icon}</span>
          <span>{log.severity}</span>
        </span>
        <span className="text-gray-400 text-[11px] font-medium whitespace-nowrap truncate max-w-[140px]">{log.service}</span>
      </div>
      
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <span className={`${severityColor} whitespace-pre-wrap break-words text-sm leading-relaxed`}>
            {log.message}
          </span>
        </div>
        {log.traceId && (
          <div className="flex items-center gap-2 mt-1 text-[10px] text-gray-500">
            <span className="font-mono bg-gray-800 px-1.5 py-0.5 rounded border border-gray-700">
              trace: {log.traceId}
            </span>
            {log.metadata && Object.keys(log.metadata).length > 0 && (
              <span className="font-mono bg-gray-800 px-1.5 py-0.5 rounded border border-gray-700">
                {JSON.stringify(log.metadata)}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function getSeverityIcon(severity: Severity): string {
  switch (severity) {
    case 'INFO': return 'ℹ';
    case 'WARN': return '⚠';
    case 'ERROR': return '✖';
    case 'FATAL': return '☠';
  }
}

function formatTimestamp(ts: string): string {
  const date = new Date(ts);
  return date.toLocaleTimeString('en-US', { 
    hour12: false, 
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit',
    fractionalSecondDigits: 3 
  });
}