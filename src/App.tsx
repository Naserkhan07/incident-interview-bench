import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createRoot } from 'react-dom/client';

// Types
import type {
  IncidentState,
  IncidentScenario,
  ServiceDefinition,
  TelemetrySeries,
  LogEntry,
  AuditEvent,
  MitigationAction,
  MitigationEffect,
  ScenarioCurve,
  CurveParams,
  GroundTruth,
  RubricWeights,
  RubricScores,
  RCADraft,
  WorkspaceTab,
  TimeRange,
  TerminalCommand,
  TerminalOutput,
  CommandContext,
  ParsedKubectlCommand,
  ParsedPsqlCommand,
  ParsedCurlCommand,
  SimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
  SCENARIO_IDS,
  ScenarioId,
  MITIGATION_IDS,
  MitigationId,
  RUBRIC_ITEMS,
  RubricItemId,
  ExportScorecard,
  Severity,
  PlaybackSpeed,
  RoleMode,
  MitigationStatus,
  RubricLevel,
  ServiceHealth,
  MetricPoint,
} from './types/incident';

import type {
  TerminalState,
  TerminalLine,
  CommandExecution,
  QuickCommand,
  SUPPORTED_BINARIES,
  COMMAND_DEFINITIONS,
  createTerminalLine,
  createAnsiSpan,
  createResult,
  parseCommand,
} from './types/terminal';

// Engine
import {
  createInitialState,
  advanceSimulation,
  applyMitigation,
  recordAuditEvent,
  calculateScore,
  getScenarioCatalog,
  formatVirtualTime,
  parseVirtualTime,
  simulateKubectlGetPods,
  simulateKubectlTopPods,
  simulateKubectlLogs,
  simulatePsqlQuery,
  simulateCurlHealth,
  simulateGrep,
  getTelemetryHistoryForChart,
  getFilteredLogs,
  getActiveAlerts,
} from './engine/simulationEngine';

import { executeCommand, getCommandHistory, clearCommandHistory } from './engine/commandParser';
import { DEFAULT_SCENARIO_ID, SCENARIOS, MITIGATION_ACTIONS } from './engine/scenarioCatalog';
import { buildTelemetrySeries, getCurrentMetrics, getServiceMetricsAtTime, estimateRecoveryTime, assessMitigationRisk } from './engine/telemetryCurves';

// Data
import { INITIAL_LOGS, POD_SNAPSHOT, TOPOLOGY_SERVICES } from './data/mockData';

// Components (will be created in subsequent files)
import { TopBar } from './components/topbar/TopBar';
import { TelemetryDashboard } from './components/telemetry/TelemetryDashboard';
import { ServiceTopology } from './components/telemetry/ServiceTopology';
import { TerminalView } from './components/workspace/TerminalView';
import { LogStreamView } from './components/workspace/LogStreamView';
import { MitigationDispatcher } from './components/workspace/MitigationDispatcher';
import { PostMortemScratchpad } from './components/workspace/PostMortemScratchpad';
import { InterviewerRubric } from './components/workspace/InterviewerRubric';
import { Badge } from './components/common/Badge';

// Styles
import './App.css';

// Constants
const TICK_INTERVAL_MS = 1000; // 1 real second = 1 sim second at 1x
const SPEED_MULTIPLIERS: Record<PlaybackSpeed, number> = {
  paused: 0,
  '1x': 1,
  '2x': 2,
  '5x': 5,
};

function App() {
  // Core simulation state
  const [incidentState, setIncidentState] = useState<IncidentState | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<ScenarioId>(DEFAULT_SCENARIO_ID);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>('1x');
  const [roleMode, setRoleMode] = useState<RoleMode>('candidate');
  const [showGroundTruth, setShowGroundTruth] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('terminal');
  const [timeRange, setTimeRange] = useState<TimeRange>('15m');
  const [rcaDraft, setRcaDraft] = useState<RCADraft>({
    incidentTitle: '',
    hypothesis: '',
    rootCause: '',
    impact: '',
    actionItems: '',
    lastSavedAt: null,
  });
  const [rubricScores, setRubricScores] = useState<Partial<Record<RubricItemId, RubricLevel>>>({});
  const [interviewerNotes, setInterviewerNotes] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [activeMitigationModal, setActiveMitigationModal] = useState<MitigationAction | null>(null);
  const [pendingMitigation, setPendingMitigation] = useState<MitigationId | null>(null);

  // Terminal state
  const [terminalState, setTerminalState] = useState<TerminalState>({
    lines: [],
    history: [],
    historyIndex: -1,
    currentInput: '',
    isProcessing: false,
    cwd: '/home/sre',
    user: 'sre',
    host: 'incident-bench',
  });

  // Refs for simulation loop
  const animationFrameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const accumulatedTimeRef = useRef<number>(0);

  // Initialize simulation
  useEffect(() => {
    const scenario = SCENARIOS.find(s => s.id === selectedScenarioId) || SCENARIOS[0];
    const initialState = createInitialState(scenario, DEFAULT_SIMULATION_CONFIG);
    setIncidentState(initialState);
    
    // Initialize terminal with welcome message
    const welcomeLines: TerminalLine[] = [
      { type: 'output', spans: [{ text: `IncidentBench v1.0.0 - ${scenario.name}`, color: 'cyan', bold: true }], timestamp: Date.now() },
      { type: 'output', spans: [{ text: `Scenario: ${scenario.description}`, color: 'white' }], timestamp: Date.now() },
      { type: 'output', spans: [{ text: `Virtual time: ${formatVirtualTime(initialState.virtualTime)}`, color: 'yellow' }], timestamp: Date.now() },
      { type: 'output', spans: [{ text: 'Type "help" for available commands.', color: 'gray' }], timestamp: Date.now() },
      { type: 'prompt', spans: [{ text: 'sre@incident-bench:~$ ', color: 'green', bold: true }], timestamp: Date.now() },
    ];
    setTerminalState(prev => ({ ...prev, lines: welcomeLines }));
    
    // Record initial audit event
    recordAuditEvent(initialState, {
      type: 'scenario_start',
      timestamp: initialState.virtualTime,
      details: { scenarioId: selectedScenarioId },
    });
  }, [selectedScenarioId]);

  // Simulation loop
  useEffect(() => {
    if (!incidentState || playbackSpeed === 'paused') {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      return;
    }

    const tick = (timestamp: number) => {
      if (!lastTickRef.current) {
        lastTickRef.current = timestamp;
      }

      const deltaMs = timestamp - lastTickRef.current;
      lastTickRef.current = timestamp;
      accumulatedTimeRef.current += deltaMs * SPEED_MULTIPLIERS[playbackSpeed];

      if (accumulatedTimeRef.current >= TICK_INTERVAL_MS) {
        const ticks = Math.floor(accumulatedTimeRef.current / TICK_INTERVAL_MS);
        accumulatedTimeRef.current %= TICK_INTERVAL_MS;

        setIncidentState(prev => {
          if (!prev) return prev;
          let newState = prev;
          for (let i = 0; i < ticks; i++) {
            newState = advanceSimulation(newState, 1);
          }
          return newState;
        });
      }

      animationFrameRef.current = requestAnimationFrame(tick);
    };

    animationFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [incidentState, playbackSpeed]);

  // Handle scenario change
  const handleScenarioChange = useCallback((scenarioId: ScenarioId) => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    lastTickRef.current = 0;
    accumulatedTimeRef.current = 0;
    setSelectedScenarioId(scenarioId);
    setPlaybackSpeed('1x');
    setActiveTab('terminal');
    setRcaDraft({
      incidentTitle: '',
      hypothesis: '',
      rootCause: '',
      impact: '',
      actionItems: '',
      lastSavedAt: null,
    });
    setRubricScores({});
    setInterviewerNotes('');
    setShowGroundTruth(false);
    setActiveMitigationModal(null);
    setPendingMitigation(null);
  }, []);

  // Handle playback controls
  const handlePlayPause = useCallback(() => {
    setPlaybackSpeed(prev => prev === 'paused' ? '1x' : 'paused');
  }, []);

  const handleSpeedChange = useCallback(() => {
    const speeds: PlaybackSpeed[] = ['1x', '2x', '5x', 'paused'];
    const currentIndex = speeds.indexOf(playbackSpeed);
    const nextIndex = (currentIndex + 1) % speeds.length;
    setPlaybackSpeed(speeds[nextIndex]);
  }, [playbackSpeed]);

  // Handle mitigation execution
  const handleMitigationClick = useCallback((action: MitigationAction) => {
    if (!incidentState) return;
    
    const risk = assessMitigationRisk(action, incidentState);
    if (risk.level === 'critical' && roleMode === 'candidate') {
      // Show confirmation modal for high-risk actions
      setActiveMitigationModal(action);
      setPendingMitigation(action.id);
    } else {
      // Execute immediately
      executeMitigation(action.id);
    }
  }, [incidentState, roleMode]);

  const executeMitigation = useCallback((mitigationId: MitigationId) => {
    setIncidentState(prev => {
      if (!prev) return prev;
      const newState = applyMitigation(prev, mitigationId);
      recordAuditEvent(newState, {
        type: 'mitigation_applied',
        timestamp: newState.virtualTime,
        details: { mitigationId, appliedBy: roleMode },
      });
      return newState;
    });
    setActiveMitigationModal(null);
    setPendingMitigation(null);
  }, [roleMode]);

  const handleMitigationConfirm = useCallback(() => {
    if (pendingMitigation) {
      executeMitigation(pendingMitigation);
    }
  }, [pendingMitigation, executeMitigation]);

  const handleMitigationCancel = useCallback(() => {
    setActiveMitigationModal(null);
    setPendingMitigation(null);
  }, []);

  // Handle terminal command execution
  const handleTerminalCommand = useCallback((command: string) => {
    if (!incidentState) return;

    setTerminalState(prev => ({ ...prev, isProcessing: true }));

    // Execute command through parser
    const result = executeCommand(command, incidentState, terminalState.history);

    setTerminalState(prev => {
      const newLines = [...prev.lines];
      
      // Add command echo
      newLines.push({
        type: 'input',
        spans: [{ text: `sre@incident-bench:~$ ${command}`, color: 'green', bold: true }],
        timestamp: Date.now(),
      });

      // Add output lines
      if (result.output.length > 0) {
        result.output.forEach(line => {
          newLines.push({
            type: line.type === 'error' ? 'error' : 'output',
            spans: line.spans.map(s => ({ text: s.text, color: s.color, bold: s.bold })),
            timestamp: Date.now(),
          });
        });
      }

      // Add new prompt
      newLines.push({
        type: 'prompt',
        spans: [{ text: 'sre@incident-bench:~$ ', color: 'green', bold: true }],
        timestamp: Date.now(),
      });

      return {
        ...prev,
        lines: newLines.slice(-1000), // Keep last 1000 lines
        history: [...prev.history, command].slice(-100),
        historyIndex: -1,
        currentInput: '',
        isProcessing: false,
      };
    });

    // Record audit event
    setIncidentState(prev => {
      if (!prev) return prev;
      return recordAuditEvent(prev, {
        type: 'command_executed',
        timestamp: prev.virtualTime,
        details: { command, exitCode: result.exitCode },
      });
    });
  }, [incidentState, terminalState.history]);

  const handleTerminalInputChange = useCallback((input: string) => {
    setTerminalState(prev => ({ ...prev, currentInput: input }));
  }, []);

  const handleTerminalKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (terminalState.currentInput.trim()) {
        handleTerminalCommand(terminalState.currentInput.trim());
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setTerminalState(prev => {
        if (prev.history.length === 0) return prev;
        const newIndex = prev.historyIndex === -1 ? prev.history.length - 1 : Math.max(0, prev.historyIndex - 1);
        return {
          ...prev,
          historyIndex: newIndex,
          currentInput: prev.history[newIndex] || '',
        };
      });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setTerminalState(prev => {
        if (prev.historyIndex === -1) return prev;
        const newIndex = prev.historyIndex === prev.history.length - 1 ? -1 : prev.historyIndex + 1;
        return {
          ...prev,
          historyIndex: newIndex,
          currentInput: newIndex === -1 ? '' : prev.history[newIndex] || '',
        };
      });
    } else if (e.key === 'Tab') {
      e.preventDefault();
      // Simple tab completion for supported commands
      const input = terminalState.currentInput.trim();
      const commands = ['kubectl', 'psql', 'curl', 'grep', 'top', 'htop', 'history', 'help'];
      const matches = commands.filter(c => c.startsWith(input.split(' ').pop() || ''));
      if (matches.length === 1) {
        const parts = input.split(' ');
        parts[parts.length - 1] = matches[0];
        setTerminalState(prev => ({ ...prev, currentInput: parts.join(' ') + ' ' }));
      }
    }
  }, [terminalState.currentInput, terminalState.history, handleTerminalCommand]);

  // Handle RCA draft changes
  const handleRcaChange = useCallback((field: keyof RCADraft, value: string) => {
    setRcaDraft(prev => ({ ...prev, [field]: value }));
  }, []);

  const handleRcaSave = useCallback(() => {
    setRcaDraft(prev => ({ ...prev, lastSavedAt: incidentState?.virtualTime || 0 }));
    if (incidentState) {
      setIncidentState(prev => {
        if (!prev) return prev;
        return recordAuditEvent(prev, {
          type: 'rca_saved',
          timestamp: prev.virtualTime,
          details: { draft: rcaDraft },
        });
      });
    }
  }, [incidentState, rcaDraft]);

  // Handle rubric scoring
  const handleRubricScore = useCallback((itemId: RubricItemId, level: RubricLevel) => {
    setRubricScores(prev => ({ ...prev, [itemId]: level }));
  }, []);

  // Handle interviewer notes
  const handleInterviewerNotesChange = useCallback((notes: string) => {
    setInterviewerNotes(notes);
  }, []);

  // Handle export scorecard
  const handleExportScorecard = useCallback(async () => {
    if (!incidentState) return;
    
    setIsExporting(true);
    
    const score = calculateScore(incidentState, rubricScores);
    const auditTrail = incidentState.auditLog;
    
    const scorecard: ExportScorecard = {
      scenarioId: incidentState.scenario.id,
      candidateName: 'Candidate',
      interviewerName: 'Interviewer',
      startedAt: incidentState.scenario.startTime,
      endedAt: incidentState.virtualTime,
      mttc: score.mttc,
      rubricScores: score.rubricScores,
      totalScore: score.totalScore,
      seniorityRating: score.seniorityRating,
      auditTrail,
      rcaDraft,
      groundTruthRevealed: showGroundTruth,
      exportedAt: Date.now(),
    };

    // Generate markdown
    const markdown = generateScorecardMarkdown(scorecard);
    
    // Download
    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `incident-scorecard-${incidentState.scenario.id}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
    
    setIsExporting(false);
    
    // Record audit event
    setIncidentState(prev => {
      if (!prev) return prev;
      return recordAuditEvent(prev, {
        type: 'scorecard_exported',
        timestamp: prev.virtualTime,
        details: { format: 'markdown' },
      });
    });
  }, [incidentState, rubricScores, rcaDraft, showGroundTruth]);

  // Handle reset
  const handleResetConfirm = useCallback(() => {
    handleScenarioChange(selectedScenarioId);
    setShowResetConfirm(false);
  }, [handleScenarioChange, selectedScenarioId]);

  // Derived data
  const currentScenario = useMemo(() => 
    SCENARIOS.find(s => s.id === selectedScenarioId) || SCENARIOS[0], 
    [selectedScenarioId]
  );

  const telemetryHistory = useMemo(() => 
    incidentState ? getTelemetryHistoryForChart(incidentState, timeRange) : null,
    [incidentState, timeRange]
  );

  const filteredLogs = useMemo(() => 
    incidentState ? getFilteredLogs(incidentState, '', 'all', ['INFO', 'WARN', 'ERROR', 'FATAL']) : [],
    [incidentState]
  );

  const activeAlerts = useMemo(() => 
    incidentState ? getActiveAlerts(incidentState) : [],
    [incidentState]
  );

  const mitigationHistory = useMemo(() => 
    incidentState ? incidentState.mitigationHistory : [],
    [incidentState]
  );

  // Render
  if (!incidentState) {
    return (
      <div className="app loading" data-testid="app-loading">
        <div className="loading-spinner" />
        <p>Initializing incident simulation...</p>
      </div>
    );
  }

  return (
    <div className="app" data-testid="app-container">
      {/* Top Bar */}
      <TopBar
        data-testid="topbar"
        scenario={currentScenario}
        scenarios={SCENARIOS}
        selectedScenarioId={selectedScenarioId}
        onScenarioChange={handleScenarioChange}
        virtualTime={incidentState.virtualTime}
        formatVirtualTime={formatVirtualTime}
        playbackSpeed={playbackSpeed}
        onPlayPause={handlePlayPause}
        onSpeedChange={handleSpeedChange}
        roleMode={roleMode}
        onRoleModeChange={setRoleMode}
        showGroundTruth={showGroundTruth}
        onToggleGroundTruth={() => setShowGroundTruth(!showGroundTruth)}
        onResetClick={() => setShowResetConfirm(true)}
        onExportClick={handleExportScorecard}
        isExporting={isExporting}
        showResetConfirm={showResetConfirm}
        onResetConfirm={handleResetConfirm}
        onResetCancel={() => setShowResetConfirm(false)}
      />

      <div className="main-layout">
        {/* Left Panel: Telemetry Dashboard */}
        <aside className="left-panel" data-testid="left-panel">
          <ServiceTopology
            data-testid="service-topology-container"
            services={TOPOLOGY_SERVICES}
            incidentState={incidentState}
            showGroundTruth={showGroundTruth && roleMode === 'interviewer'}
            groundTruth={currentScenario.groundTruth}
          />
          
          <TelemetryDashboard
            data-testid="telemetry-dashboard"
            telemetryHistory={telemetryHistory}
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
            activeAlerts={activeAlerts}
            incidentState={incidentState}
            showGroundTruth={showGroundTruth && roleMode === 'interviewer'}
          />
        </aside>

        {/* Right Panel: Workspace */}
        <main className="right-panel" data-testid="right-panel">
          {/* Tab Navigation */}
          <nav className="workspace-tabs" data-testid="workspace-tabs" role="tablist">
            <button
              data-testid="tab-btn-terminal"
              role="tab"
              aria-selected={activeTab === 'terminal'}
              className={activeTab === 'terminal' ? 'active' : ''}
              onClick={() => setActiveTab('terminal')}
            >
              Terminal
            </button>
            <button
              data-testid="tab-btn-logs"
              role="tab"
              aria-selected={activeTab === 'logs'}
              className={activeTab === 'logs' ? 'active' : ''}
              onClick={() => setActiveTab('logs')}
            >
              Logs
            </button>
            <button
              data-testid="tab-btn-mitigations"
              role="tab"
              aria-selected={activeTab === 'mitigations'}
              className={activeTab === 'mitigations' ? 'active' : ''}
              onClick={() => setActiveTab('mitigations')}
            >
              Mitigations
            </button>
            <button
              data-testid="tab-btn-rca"
              role="tab"
              aria-selected={activeTab === 'rca'}
              className={activeTab === 'rca' ? 'active' : ''}
              onClick={() => setActiveTab('rca')}
            >
              RCA Scratchpad
            </button>
            {(roleMode === 'interviewer' || showGroundTruth) && (
              <button
                data-testid="tab-btn-rubric"
                role="tab"
                aria-selected={activeTab === 'rubric'}
                className={activeTab === 'rubric' ? 'active' : ''}
                onClick={() => setActiveTab('rubric')}
              >
                Evaluation Rubric
              </button>
            )}
          </nav>

          {/* Tab Panels */}
          <div className="tab-panels" data-testid="tab-panels">
            {activeTab === 'terminal' && (
              <TerminalView
                data-testid="terminal-view"
                terminalState={terminalState}
                onCommand={handleTerminalCommand}
                onInputChange={handleTerminalInputChange}
                onKeyDown={handleTerminalKeyDown}
                incidentState={incidentState}
                quickCommands={[
                  { id: 'kubectl-pods', label: 'kubectl get pods', command: 'kubectl get pods -n prod', dataTestId: 'quick-cmd-kubectl-pods' },
                  { id: 'kubectl-top', label: 'kubectl top pods', command: 'kubectl top pods -n prod', dataTestId: 'quick-cmd-kubectl-top' },
                  { id: 'psql-stat', label: 'psql pg_stat_activity', command: 'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"', dataTestId: 'quick-cmd-psql-stat' },
                  { id: 'curl-health', label: 'curl health check', command: 'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz', dataTestId: 'quick-cmd-curl-health' },
                ]}
              />
            )}

            {activeTab === 'logs' && (
              <LogStreamView
                data-testid="log-stream-view"
                logs={filteredLogs}
                incidentState={incidentState}
                onSearchChange={(query) => {}}
                onServiceFilterChange={(service) => {}}
                onLevelFilterChange={(levels) => {}}
                onAutoScrollToggle={(enabled) => {}}
              />
            )}

            {activeTab === 'mitigations' && (
              <MitigationDispatcher
                data-testid="mitigation-dispatcher"
                actions={MITIGATION_ACTIONS.filter(a => a.scenarioIds.includes(selectedScenarioId))}
                history={mitigationHistory}
                incidentState={incidentState}
                onActionClick={handleMitigationClick}
                activeModal={activeMitigationModal}
                onModalConfirm={handleMitigationConfirm}
                onModalCancel={handleMitigationCancel}
                roleMode={roleMode}
              />
            )}

            {activeTab === 'rca' && (
              <PostMortemScratchpad
                data-testid="post-mortem-scratchpad"
                draft={rcaDraft}
                onChange={handleRcaChange}
                onSave={handleRcaSave}
                incidentState={incidentState}
                lastSavedAt={rcaDraft.lastSavedAt}
              />
            )}

            {activeTab === 'rubric' && (
              <InterviewerRubric
                data-testid="interviewer-rubric"
                rubricItems={RUBRIC_ITEMS}
                scores={rubricScores}
                onScoreChange={handleRubricScore}
                interviewerNotes={interviewerNotes}
                onNotesChange={handleInterviewerNotesChange}
                auditTrail={incidentState.auditLog}
                incidentState={incidentState}
                showGroundTruth={showGroundTruth}
                groundTruth={currentScenario.groundTruth}
              />
            )}
          </div>
        </main>
      </div>

      {/* Reset Confirmation Modal */}
      {showResetConfirm && (
        <div className="modal-overlay" data-testid="reset-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="reset-modal-title">
          <div className="modal">
            <h2 id="reset-modal-title">Reset Scenario</h2>
            <p>This will restart the incident from T+00:00 and clear all progress. Are you sure?</p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowResetConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleResetConfirm}>Reset</button>
            </div>
          </div>
        </div>
      )}

      {/* Mitigation Confirmation Modal */}
      {activeMitigationModal && (
        <div className="modal-overlay" data-testid="mitigation-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="mitigation-modal-title">
          <div className="modal">
            <h2 id="mitigation-modal-title">Confirm Mitigation</h2>
            <h3>{activeMitigationModal.name}</h3>
            <p>{activeMitigationModal.description}</p>
            <div className="mitigation-details">
              <p><strong>Execution Latency:</strong> {activeMitigationModal.executionLatency}s</p>
              <p><strong>Blast Radius Risk:</strong> <Badge variant={activeMitigationModal.riskLevel}>{activeMitigationModal.riskLevel}</Badge></p>
              <p><strong>Rollback Possible:</strong> {activeMitigationModal.rollbackPossible ? 'Yes' : 'No'}</p>
            </div>
            <div className="modal-actions">
              <button 
                data-testid="mitigation-modal-cancel-btn"
                className="btn btn-secondary" 
                onClick={handleMitigationCancel}
              >
                Cancel
              </button>
              <button 
                data-testid="mitigation-modal-confirm-btn"
                className={`btn ${activeMitigationModal.riskLevel === 'critical' ? 'btn-danger' : 'btn-primary'}`}
                onClick={handleMitigationConfirm}
              >
                Execute
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper function to generate scorecard markdown
function generateScorecardMarkdown(scorecard: ExportScorecard): string {
  const lines = [
    `# IncidentBench Scorecard`,
    ``,
    `**Scenario:** ${scorecard.scenarioId}`,
    `**Candidate:** ${scorecard.candidateName}`,
    `**Interviewer:** ${scorecard.interviewerName}`,
    `**Started:** ${new Date(scorecard.startedAt).toISOString()}`,
    `**Ended:** ${new Date(scorecard.endedAt).toISOString()}`,
    `**MTTC:** ${scorecard.mttc}s`,
    `**Total Score:** ${scorecard.totalScore}/100`,
    `**Seniority Rating:** ${scorecard.seniorityRating}`,
    `**Ground Truth Revealed:** ${scorecard.groundTruthRevealed ? 'Yes' : 'No'}`,
    `**Exported:** ${new Date(scorecard.exportedAt).toISOString()}`,
    ``,
    `## Rubric Scores`,
    ``,
  ];

  Object.entries(scorecard.rubricScores).forEach(([item, score]) => {
    lines.push(`- **${item}:** ${score}/3`);
  });

  lines.push(``, `## RCA Draft`, ``);
  lines.push(`### Incident Title`);
  lines.push(scorecard.rcaDraft.incidentTitle || '_Not provided_');
  lines.push(``);
  lines.push(`### Hypothesis`);
  lines.push(scorecard.rcaDraft.hypothesis || '_Not provided_');
  lines.push(``);
  lines.push(`### Root Cause`);
  lines.push(scorecard.rcaDraft.rootCause || '_Not provided_');
  lines.push(``);
  lines.push(`### Impact`);
  lines.push(scorecard.rcaDraft.impact || '_Not provided_');
  lines.push(``);
  lines.push(`### Action Items`);
  lines.push(scorecard.rcaDraft.actionItems || '_Not provided_');
  lines.push(``);
  lines.push(`## Audit Trail`, ``);

  scorecard.auditTrail.forEach(event => {
    const time = new Date(event.timestamp).toISOString().substr(11, 12);
    lines.push(`- **[${time}]** ${event.type}: ${JSON.stringify(event.details)}`);
  });

  return lines.join('\n');
}

export default App;