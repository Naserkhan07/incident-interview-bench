import React, { useState, useRef, useCallback } from 'react';
import TerminalView from './TerminalView';
import LogStreamView from './LogStreamView';
import { MitigationDispatcher } from './MitigationDispatcher';
import { RcaScratchpad } from './RcaScratchpad';
import InterviewerRubric from './InterviewerRubric';
import {
  WorkspaceTab,
  RoleMode,
  IncidentState,
  MitigationAction,
  AuditEvent,
  LogEntry,
  RCADraft,
} from '../types/incident';
import { TerminalLine } from '../types/terminal';
import { SCENARIOS } from '../data/scenarioCatalog';

interface WorkspaceProps {
  state: IncidentState;
  roleMode: RoleMode;
  onTabChange: (tab: WorkspaceTab) => void;
  onCommandExecute: (command: string) => void;
  onLogSearch: (query: string) => void;
  onLogServiceFilter: (service: string | null) => void;
  onLogLevelFilter: (levels: string[]) => void;
  onLogAutoScrollToggle: (enabled: boolean) => void;
  onMitigationSelect: (action: MitigationAction) => void;
  onMitigationConfirm: (actionId: string, params?: Record<string, unknown>) => void;
  onMitigationCancel: () => void;
  onRcaSave: (draft: Partial<RCADraft>) => void;
  onRubricScore: (itemId: string, score: number) => void;
  onInterviewerNotes: (notes: string) => void;
  activeMitigationModal: { action: MitigationAction | null; isOpen: boolean };
  terminalHistory: TerminalLine[];
  terminalInput: string;
  onTerminalInputChange: (value: string) => void;
  onTerminalSubmit: (e: React.FormEvent) => void;
  onTerminalClear: () => void;
  logSearchQuery: string;
  logServiceFilter: string | null;
  logLevelFilters: string[];
  logAutoScroll: boolean;
  filteredLogs: LogEntry[];
  rcaDraft: RCADraft;
  rubricScores: Record<string, number>;
  interviewerNotes: string;
  auditTrail: AuditEvent[];
}

export const Workspace: React.FC<WorkspaceProps> = ({
  state,
  roleMode,
  onTabChange,
  onLogSearch,
  onLogServiceFilter,
  onLogLevelFilter,
  onLogAutoScrollToggle,
  onMitigationSelect,
  onMitigationConfirm,
  onMitigationCancel,
  onRcaSave,
  onRubricScore,
  onInterviewerNotes,
  activeMitigationModal,
  terminalHistory,
  terminalInput,
  onTerminalInputChange,
  onTerminalSubmit,
  onTerminalClear,
  logSearchQuery,
  logServiceFilter,
  logLevelFilters,
  logAutoScroll,
  filteredLogs,
  rcaDraft,
  rubricScores,
  interviewerNotes,
  auditTrail,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('terminal');
  const tabRefs = useRef<HTMLButtonElement[]>([]);

  const scenario = SCENARIOS.find((s) => s.id === state.scenarioId) ?? SCENARIOS[0];
  const appliedMitigations = (state as unknown as { appliedMitigations?: unknown }).appliedMitigations ?? [];

  const tabs: { id: WorkspaceTab; label: string; testId: string; disabled?: boolean }[] = [
    { id: 'terminal', label: 'Terminal', testId: 'tab-btn-terminal' },
    { id: 'logs', label: 'Logs', testId: 'tab-btn-logs' },
    { id: 'mitigations', label: 'Mitigations', testId: 'tab-btn-mitigations' },
    { id: 'rca', label: 'RCA Scratchpad', testId: 'tab-btn-rca' },
    { id: 'rubric', label: 'Evaluation', testId: 'tab-btn-rubric', disabled: roleMode !== 'interviewer' },
  ];

  const handleTabClick = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    onTabChange(tab);
  }, [onTabChange]);

  const renderTabContent = useCallback(() => {
    switch (activeTab) {
      case 'terminal':
        return (
          <TerminalView
            history={terminalHistory}
            inputValue={terminalInput}
            onInputChange={onTerminalInputChange}
            onSubmit={onTerminalSubmit}
            onClear={onTerminalClear}
            dataTestId="terminal-output-window"
            inputTestId="terminal-command-input"
            clearTestId="terminal-clear-btn"
            quickCommands={[
              { label: 'kubectl get pods', command: 'kubectl get pods -n prod', testId: 'quick-cmd-kubectl-pods' },
              { label: 'kubectl top pods', command: 'kubectl top pods -n prod', testId: 'quick-cmd-kubectl-top' },
              { label: 'psql pg_stat_activity', command: 'psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"', testId: 'quick-cmd-psql-stat' },
              { label: 'curl healthz', command: 'curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz', testId: 'quick-cmd-curl-health' },
            ]}
          />
        );
      case 'logs':
        return (
          <LogStreamView
            logs={filteredLogs}
            searchQuery={logSearchQuery}
            onSearchChange={onLogSearch}
            serviceFilter={logServiceFilter}
            onServiceFilterChange={onLogServiceFilter}
            levelFilters={logLevelFilters}
            onLevelFiltersChange={onLogLevelFilter}
            autoScroll={logAutoScroll}
            onAutoScrollToggle={onLogAutoScrollToggle}
            searchTestId="log-search-input"
            serviceFilterTestId="log-service-filter-dropdown"
            levelFilterTestId="log-level-filter-selector"
            autoScrollTestId="log-autoscroll-toggle-btn"
            containerTestId="log-stream-container"
            rowTestIdPrefix="log-entry-row"
            availableServices={scenario.services.map((s: { id: string }) => s.id)}
          />
        );
      case 'mitigations':
        return (
          <MitigationDispatcher
            scenario={scenario as any}
            appliedMitigations={appliedMitigations as any}
            availableActions={scenario.mitigations as any}
            onActionSelect={onMitigationSelect}
            onConfirm={onMitigationConfirm}
            onCancel={onMitigationCancel}
            activeModal={activeMitigationModal}
            containerTestId="mitigation-dispatcher-container"
            confirmModalTestId="mitigation-confirm-modal"
            confirmBtnTestId="mitigation-modal-confirm-btn"
            cancelBtnTestId="mitigation-modal-cancel-btn"
            historyTestId="mitigation-history-timeline"
            actionTestIds={{
              'rollback-analytics': 'mitigation-action-rollback-analytics',
              'scaleup-checkout': 'mitigation-action-scaleup-checkout',
              'restart-db': 'mitigation-action-restart-db',
              'kill-idle-conns': 'mitigation-action-kill-idle-conns',
              'enable-rate-limiting': 'mitigation-action-enable-rate-limiting',
            }}
          />
        );
      case 'rca':
        return (
          <RcaScratchpad
            draft={rcaDraft}
            onSave={onRcaSave}
            titleTestId="rca-incident-title-input"
            hypothesisTestId="rca-hypothesis-textarea"
            rootCauseTestId="rca-root-cause-textarea"
            impactTestId="rca-impact-textarea"
            actionItemsTestId="rca-action-items-textarea"
            saveBtnTestId="rca-save-draft-btn"
          />
        );
      case 'rubric':
        return (
          <InterviewerRubric
            scores={rubricScores}
            onScoreChange={onRubricScore}
            notes={interviewerNotes}
            onNotesChange={onInterviewerNotes}
            auditTrail={auditTrail}
            containerTestId="interviewer-rubric-container"
            telemetryTestId="rubric-score-telemetry"
            hypothesisTestId="rubric-score-hypothesis"
            blastRadiusTestId="rubric-score-blast-radius"
            rcaTestId="rubric-score-rca"
            notesTestId="interviewer-private-notes-input"
            auditFeedTestId="audit-trail-event-feed"
          />
        );
      default:
        return null;
    }
  }, [
    activeTab,
    terminalHistory,
    terminalInput,
    onTerminalInputChange,
    onTerminalSubmit,
    onTerminalClear,
    filteredLogs,
    logSearchQuery,
    onLogSearch,
    logServiceFilter,
    onLogServiceFilter,
    logLevelFilters,
    onLogLevelFilter,
    logAutoScroll,
    onLogAutoScrollToggle,
    scenario,
    appliedMitigations,
    onMitigationSelect,
    onMitigationConfirm,
    onMitigationCancel,
    activeMitigationModal,
    rcaDraft,
    onRcaSave,
    rubricScores,
    onRubricScore,
    interviewerNotes,
    onInterviewerNotes,
    auditTrail,
  ]);

  return (
    <div className="flex-1 flex flex-col bg-gray-950 border-l border-gray-800 overflow-hidden" data-testid="workspace-panel">
      <div className="flex border-b border-gray-800 bg-gray-900 px-2 overflow-x-auto" role="tablist" aria-label="Workspace tabs">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el!;
            }}
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            id={`tab-${tab.id}`}
            onClick={() => !tab.disabled && handleTabClick(tab.id)}
            disabled={tab.disabled}
            data-testid={tab.testId}
            className={`px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === tab.id
                ? 'text-white bg-gray-800 border-b-2 border-cyan-400'
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800'
            } ${tab.disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {tab.label}
            {tab.id === 'rubric' && roleMode === 'interviewer' && (
              <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-purple-600 text-white">INT</span>
            )}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-hidden relative" role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {renderTabContent()}
      </div>

      {activeMitigationModal.isOpen && activeMitigationModal.action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="mitigation-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="mitigation-modal-title">
          <div className="bg-gray-900 border border-gray-700 rounded-lg p-6 w-full max-w-md mx-4 shadow-xl">
            <h3 id="mitigation-modal-title" className="text-lg font-semibold text-white mb-2">
              Confirm Mitigation: {activeMitigationModal.action.name}
            </h3>
            <p className="text-gray-300 mb-4">{activeMitigationModal.action.description}</p>
            <div className="space-y-2 mb-4">
              <div className="text-sm text-gray-400">
                <span className="text-white">Execution Latency:</span> {activeMitigationModal.action.executionLatency}s
              </div>
              <div className="text-sm text-gray-400">
                <span className="text-white">Blast Radius:</span>{' '}
                <span className="px-2 py-0.5 text-xs rounded bg-gray-700 text-white">{activeMitigationModal.action.riskLevel}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={onMitigationCancel}
                data-testid="mitigation-modal-cancel-btn"
                className="px-4 py-2 text-sm font-medium text-gray-300 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (activeMitigationModal.action) {
                    onMitigationConfirm(activeMitigationModal.action.id);
                  }
                }}
                data-testid="mitigation-modal-confirm-btn"
                className="px-4 py-2 text-sm font-medium text-white bg-cyan-600 hover:bg-cyan-500 transition-colors rounded"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};