import React, { useState, useCallback, useMemo } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import { MitigationStatus } from '../types/incident';

interface MitigationAction {
  id: string;
  name: string;
  description: string;
  scenarioId: string;
}

const MITIGATION_ACTIONS: MitigationAction[] = [
  {
    id: 'rollback-analytics',
    name: 'Rollback Analytics Sync',
    description: 'Rollback analytics-sync deployment from v2.4.1 to v2.4.0.',
    scenarioId: 'scenario-db-pool-exhaustion',
  },
  {
    id: 'scaleup-checkout',
    name: 'Scale Up Checkout Service',
    description: 'Scale checkout-svc from 10 to 30 replicas.',
    scenarioId: 'scenario-db-pool-exhaustion',
  },
  {
    id: 'restart-db',
    name: 'Restart Primary Database',
    description: 'Hard restart of primary PostgreSQL node.',
    scenarioId: 'scenario-db-pool-exhaustion',
  },
  {
    id: 'kill-idle-conns',
    name: 'Kill Idle Connections',
    description: 'Terminate idle-in-transaction connections older than 30s.',
    scenarioId: 'scenario-db-pool-exhaustion',
  },
  {
    id: 'enable-rate-limiting',
    name: 'Enable Rate Limiting',
    description: 'Enable 30% traffic shedding at ingress.',
    scenarioId: 'scenario-db-pool-exhaustion',
  },
];

interface MitigationHistoryEntry {
  id: string;
  mitigationId: string;
  timestamp: number;
  status: MitigationStatus;
  virtualTime: string;
}

const MITIGATION_DETAILS: Record<string, {
  description: string;
  executionLatency: string;
  blastRadius: 'Low' | 'Medium' | 'High' | 'Critical';
  riskLevel: 'Safe' | 'Caution' | 'Dangerous' | 'Catastrophic';
}> = {
  'rollback-analytics': {
    description: 'Rollback analytics-sync deployment from v2.4.1 to v2.4.0 to stop the goroutine connection leak.',
    executionLatency: '~15s rollout',
    blastRadius: 'Low',
    riskLevel: 'Safe',
  },
  'scaleup-checkout': {
    description: 'Scale checkout-svc from 10 to 30 replicas to handle increased load.',
    executionLatency: '~45s rollout',
    blastRadius: 'Critical',
    riskLevel: 'Catastrophic',
  },
  'restart-db': {
    description: 'Hard restart of primary PostgreSQL node to clear connection pool.',
    executionLatency: '~60s failover + recovery',
    blastRadius: 'Critical',
    riskLevel: 'Catastrophic',
  },
  'kill-idle-conns': {
    description: 'Execute pg_terminate_backend() for idle-in-transaction connections > 30s.',
    executionLatency: '~5s immediate',
    blastRadius: 'Low',
    riskLevel: 'Safe',
  },
  'enable-rate-limiting': {
    description: 'Enable 30% traffic shedding at ingress for non-essential endpoints.',
    executionLatency: '~10s config push',
    blastRadius: 'Medium',
    riskLevel: 'Caution',
  },
};

function Badge({
  variant,
  children,
}: {
  variant: 'neutral' | 'success' | 'warning' | 'danger' | 'critical';
  children: React.ReactNode;
}) {
  const base = 'inline-flex items-center px-2.5 py-0.5 rounded text-xs font-medium border';
  const variants: Record<string, string> = {
    neutral: 'bg-gray-700 text-gray-300 border-gray-600',
    success: 'bg-green-900/20 text-green-400 border-green-700/50',
    warning: 'bg-amber-900/20 text-amber-400 border-amber-700/50',
    danger: 'bg-red-900/20 text-red-400 border-red-700/50',
    critical: 'bg-red-900 text-red-200 border-red-500',
  };
  return (
    <span className={`${base} ${variants[variant] ?? variants.neutral}`}>
      {children}
    </span>
  );
}

export function MitigationDispatcher(): JSX.Element {
  const { state, applyMitigation, recordAuditEvent } = useSimulation();
  const [selectedMitigation, setSelectedMitigation] = useState<MitigationAction | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [history, setHistory] = useState<MitigationHistoryEntry[]>([]);

  const availableMitigations = useMemo(() => {
    return MITIGATION_ACTIONS.filter(action => action.scenarioId === state.scenarioId);
  }, [state.scenarioId]);

  const handleMitigationClick = useCallback((mitigation: MitigationAction) => {
    setSelectedMitigation(mitigation);
    setModalOpen(true);
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!selectedMitigation) return;

    const entryId = `mit-${Date.now()}`;
    const virtualTime = state.virtualTime;

    setExecutingId(selectedMitigation.id);
    setHistory(prev => [...prev, {
      id: entryId,
      mitigationId: selectedMitigation.id,
      timestamp: Date.now(),
      status: 'in_progress',
      virtualTime,
    }]);

    recordAuditEvent({
      type: 'mitigation_triggered',
      timestamp: state.virtualTimeMs,
      virtualTime,
      payload: { mitigationId: selectedMitigation.id, mitigationName: selectedMitigation.name },
    });

    try {
      await applyMitigation(selectedMitigation.id);

      setHistory(prev => prev.map(h =>
        h.id === entryId ? { ...h, status: 'success' } : h
      ));

      recordAuditEvent({
        type: 'mitigation_completed',
        timestamp: state.virtualTimeMs,
        virtualTime: state.virtualTime,
        payload: { mitigationId: selectedMitigation.id, status: 'success' },
      });
    } catch (error) {
      setHistory(prev => prev.map(h =>
        h.id === entryId ? { ...h, status: 'failed' } : h
      ));

      recordAuditEvent({
        type: 'mitigation_completed',
        timestamp: state.virtualTimeMs,
        virtualTime: state.virtualTime,
        payload: { mitigationId: selectedMitigation.id, status: 'failed', error: String(error) },
      });
    } finally {
      setExecutingId(null);
      setModalOpen(false);
      setSelectedMitigation(null);
    }
  }, [selectedMitigation, state.virtualTime, state.virtualTimeMs, applyMitigation, recordAuditEvent]);

  const handleCancel = useCallback(() => {
    setModalOpen(false);
    setSelectedMitigation(null);
  }, []);

  const getStatusBadge = (status: MitigationStatus) => {
    switch (status) {
      case 'in_progress': return <Badge variant="warning">In Progress</Badge>;
      case 'success': return <Badge variant="success">Success</Badge>;
      case 'failed': return <Badge variant="danger">Failed</Badge>;
      case 'worsened': return <Badge variant="danger">Worsened</Badge>;
      default: return <Badge variant="neutral">Pending</Badge>;
    }
  };

  const getRiskBadge = (risk: string) => {
    switch (risk) {
      case 'Safe': return <Badge variant="success">{risk}</Badge>;
      case 'Caution': return <Badge variant="warning">{risk}</Badge>;
      case 'Dangerous': return <Badge variant="danger">{risk}</Badge>;
      case 'Catastrophic': return <Badge variant="critical">{risk}</Badge>;
      default: return <Badge variant="neutral">{risk}</Badge>;
    }
  };

  const getBlastRadiusBadge = (radius: string) => {
    switch (radius) {
      case 'Low': return <Badge variant="success">{radius}</Badge>;
      case 'Medium': return <Badge variant="warning">{radius}</Badge>;
      case 'High': return <Badge variant="danger">{radius}</Badge>;
      case 'Critical': return <Badge variant="critical">{radius}</Badge>;
      default: return <Badge variant="neutral">{radius}</Badge>;
    }
  };

  return (
    <div className="h-full flex flex-col p-4 overflow-y-auto" data-testid="mitigation-dispatcher-container">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-gray-100 mb-2">Mitigation Runbook Dispatcher</h2>
        <p className="text-sm text-gray-400">
          Select an intervention to execute. Each action has an execution latency, blast radius risk, and success curve.
          Confirm before applying — destructive actions cannot be easily reversed.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 mb-4">
        {availableMitigations.map(mitigation => {
          const details = MITIGATION_DETAILS[mitigation.id];
          const isExecuting = executingId === mitigation.id;
          const historyEntry = history.find(h => h.mitigationId === mitigation.id);
          const status = historyEntry?.status || 'available';

          return (
            <div
              key={mitigation.id}
              className="bg-gray-800/50 border border-gray-700 rounded-lg p-4 hover:border-gray-600 transition-colors"
              data-testid={`mitigation-action-${mitigation.id.replace(/_/g, '-')}`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="font-medium text-gray-100">{mitigation.name}</h3>
                    {getStatusBadge(status)}
                  </div>
                  <p className="text-sm text-gray-300 mb-3">{details?.description || mitigation.description}</p>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="flex items-center gap-1 text-gray-400">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      {details?.executionLatency || 'Unknown latency'}
                    </span>
                    <span className="flex items-center gap-1 text-gray-400">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                      </svg>
                      Blast Radius:
                    </span>
                    {getBlastRadiusBadge(details?.blastRadius || 'Unknown')}
                    <span className="flex items-center gap-1 text-gray-400">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      Risk:
                    </span>
                    {getRiskBadge(details?.riskLevel || 'Unknown')}
                  </div>
                </div>
                <button
                  onClick={() => handleMitigationClick(mitigation)}
                  disabled={isExecuting || status === 'success' || status === 'in_progress'}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  {isExecuting ? 'Executing...' : status === 'success' ? 'Applied' : 'Execute'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-gray-700 pt-4">
        <h3 className="font-medium text-gray-100 mb-3">Mitigation History Timeline</h3>
        <div
          className="space-y-2 max-h-64 overflow-y-auto"
          data-testid="mitigation-history-timeline"
        >
          {history.length === 0 ? (
            <p className="text-sm text-gray-500 text-center">No mitigation history yet.</p>
          ) : (
            history.map(entry => {
              const mitigation = MITIGATION_ACTIONS.find(m => m.id === entry.mitigationId);
              return (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 text-sm p-2 bg-gray-800/30 rounded border border-gray-700/50"
                >
                  <span className="text-gray-400">{entry.virtualTime}</span>
                  {getStatusBadge(entry.status)}
                  <span className="flex-1 text-gray-300">{mitigation?.name || entry.mitigationId}</span>
                  <span className="text-gray-500">{new Date(entry.timestamp).toLocaleTimeString()}</span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {modalOpen && selectedMitigation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-testid="mitigation-confirm-modal">
          <div className="bg-gray-800 border border-gray-600 rounded-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-gray-100 mb-2">Confirm Mitigation</h3>
            <p className="text-sm text-gray-300 mb-4">
              Are you sure you want to execute <strong className="text-gray-100">{selectedMitigation.name}</strong>?
            </p>
            <p className="text-xs text-gray-400 mb-4">{selectedMitigation.description}</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={handleCancel}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirm}
                disabled={executingId === selectedMitigation.id}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
              >
                {executingId === selectedMitigation.id ? 'Executing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}