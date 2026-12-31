import React from 'react';

import TopBar from './components/TopBar';
import LogStreamView from './components/LogStreamView';
import { MitigationDispatcher } from './components/MitigationDispatcher';
import { RcaScratchpad } from './components/RcaScratchpad';
import TelemetryDashboard from './components/TelemetryDashboard';
import { useSimulationEngine } from './hooks/useSimulationEngine';

function App() {
  const { state, applyMitigation, recordAuditEvent } = useSimulationEngine();

  return (
    <div className="incident-bench" data-testid="app">
      <TopBar />
      <div className="incident-bench__body" data-testid="app-body">
        <aside className="incident-bench__sidebar" data-testid="app-sidebar">
          <LogStreamView state={{ ...(state as unknown as Record<string, unknown>), logs: state.logs, clock: state.clock }} />
          <RcaScratchpad />
        </aside>
        <main className="incident-bench__main" data-testid="app-main">
          <TelemetryDashboard />
          <MitigationDispatcher state={{ scenarioId: state.scenarioId, virtualTime: state.clock.formatted, virtualTimeMs: state.virtualTimeMs }}
            applyMitigation={applyMitigation}
            recordAuditEvent={recordAuditEvent}
          />
        </main>
      </div>
    </div>
  );
}

export default App;