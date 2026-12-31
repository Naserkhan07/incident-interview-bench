import React, { useEffect, useState } from 'react';

import type { IncidentState, ScenarioId } from './types/incident';
import { DEFAULT_SIMULATION_CONFIG } from './types/incident';

import { createInitialState, recordAuditEvent } from './engine/simulationEngine';

import { DEFAULT_SCENARIO_ID, SCENARIOS } from './data/scenarioCatalog';

function App() {
  const [incidentState, setIncidentState] = useState<IncidentState | null>(null);
  const selectedScenarioId: ScenarioId = DEFAULT_SCENARIO_ID;

  useEffect(() => {
    const scenario = SCENARIOS.find((s) => s.id === selectedScenarioId) || SCENARIOS[0]!;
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

  return React.createElement(
    'div',
    null,
    incidentState
      ? React.createElement('pre', null, JSON.stringify(incidentState, null, 2))
      : React.createElement('div', null, 'Loading...')
  );
}

export default App;