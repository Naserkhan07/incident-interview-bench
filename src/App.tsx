import React, { useState, useEffect, useCallback } from 'react';

// Types
import type {
  IncidentState,
  AuditEvent,
  RCADraft,
  WorkspaceTab,
  RoleMode,
  ScenarioId,
  RubricItemId,
  RubricLevel,
} from './types/incident';

import { DEFAULT_SIMULATION_CONFIG } from './types/incident';

// Engine
import { createInitialState, recordAuditEvent } from './engine/simulationEngine';

// Data
import { DEFAULT_SCENARIO_ID, SCENARIOS } from './data/scenarioCatalog';

// Components
import { TopBar } from './components/TopBar';
import { TelemetryDashboard } from './components/TelemetryDashboard';
import { TerminalView } from './components/TerminalView';
import { LogStreamView } from './components/LogStreamView';
import { MitigationDispatcher } from './components/MitigationDispatcher';
import RcaScratchpad from './components/RcaScratchpad';
import InterviewerRubric from './components/InterviewerRubric';

function App() {
  const [incidentState, setIncidentState] = useState<IncidentState | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<ScenarioId>(DEFAULT_SCENARIO_ID);
  const [roleMode, setRoleMode] = useState<RoleMode>('candidate');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('terminal');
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

  useEffect(() => {
    const scenario = SCENARIOS.find(s => s.id === selectedScenarioId) || SCENARIOS[0];
    const initialState = createInitialState(scenario, DEFAULT_SIMULATION_CONFIG);
    setIncidentState(initialState);

    recordAuditEvent(initialState, {
      id: crypto.randomUUID(),
      type: 'scenario_start',
      timestamp: initialState.virtualTime,
      realTimestamp: Date.now(),
      details: { scenarioId: selectedScenarioId },
    });
  }, [selectedScenarioId]);

  const handleCommandSubmit = useCallback(
    (input: string) => {
      if (!incidentState) return;
      recordAuditEvent(incidentState, {
        id: crypto.randomUUID(),
        type: 'command',
        timestamp: incidentState.virtualTime,
        realTimestamp: Date.now(),
        details: { input },
      });
    },
    [incidentState]
  );

  const handleAuditEvent = useCallback(
    (event: Omit<AuditEvent, 'id' | 'realTimestamp'>) => {
      if (!incidentState) return;
      recordAuditEvent(incidentState, {
        id: crypto.randomUUID(),
        realTimestamp: Date.now(),
        timestamp: incidentState.virtualTime,
        ...event,
      });
    },
    [incidentState]
  );

  const renderTabContent = () => {
    switch (activeTab) {
      case 'terminal':
        return (
          <TerminalView
            incidentState={incidentState}
            onCommandSubmit={handleCommandSubmit}
            onAuditEvent={handleAuditEvent}
          />
        );
      case 'mitigations':
        return <MitigationDispatcher incidentState={incidentState} />;
      case 'rubric':
        return (
          <InterviewerRubric
            incidentState={incidentState}
            rubricScores={rubricScores}
            onRubricScoreChange