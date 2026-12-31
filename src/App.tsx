import React from 'react';

import TopBar from './components/TopBar';
import LogStreamView from './components/LogStreamView';
import { MitigationDispatcher } from './components/MitigationDispatcher';
import { RcaScratchpad } from './components/RcaScratchpad';
import TelemetryDashboard from './components/TelemetryDashboard';

function App() {
  return (
    <div className="incident-bench" data-testid="app">
      <TopBar />
      <div className="incident-bench__body" data-testid="app-body">
        <aside className="incident-bench__sidebar" data-testid="app-sidebar">
          <LogStreamView state={{} as any} />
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