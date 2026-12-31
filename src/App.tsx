import React from 'react';

import { useSimulation } from './hooks/useSimulation';
import TopBar from './components/TopBar';
import LogStreamView from './components/LogStreamView';
import MitigationDispatcher from './components/MitigationDispatcher';
import RcaScratchpad from './components/RcaScratchpad';
import TelemetryDashboard from './components/TelemetryDashboard';

function App() {
  const { scenarioId, playbackSpeed, roleMode, dispatch } = useSimulation();

  return (
    <div className="incident-bench" data-testid="app">
      <TopBar
        scenarioId={scenarioId}
        playbackSpeed={playbackSpeed}
        roleMode={roleMode}
        onDispatch={dispatch}
      />
      <div className="incident-bench__body" data-testid="app-body">
        <aside className="incident-bench__sidebar" data-testid="app-sidebar">
          <LogStreamView />
          <RcaScratchpad />
        </aside>
        <main className="incident-bench__main" data-testid="app-main">
          <TelemetryDashboard />
          <MitigationDispatcher />
        </main>
      </div>
    </div>
  );
}

export default App;