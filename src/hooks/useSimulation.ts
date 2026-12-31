import { useState, useCallback } from 'react';
import type { AuditEvent, IncidentState, LogEntry, MitigationStatus, PlaybackSpeed } from '../types/incident';

export function formatVirtualTime(secondsOrMs: number): string {
  const totalSec = secondsOrMs > 10_000 ? Math.floor(secondsOrMs / 1000) : Math.floor(secondsOrMs);
  const clamped = Math.max(0, totalSec);
  const mins = Math.floor(clamped / 60).toString().padStart(2, '0');
  const secs = (clamped % 60).toString().padStart(2, '0');
  return `T+${mins}:${secs}`;
}

export interface ExtendedIncidentState extends IncidentState {
  logs: LogEntry[];
  clock: { formatted: string };
  virtualTimeMs: number;
  virtualTimeFormatted: string;
  severity: string;
  isRunning: boolean;
}

const BASE_STATE: IncidentState = {
  scenarioId: 'scenario-db-pool-exhaustion',
  virtualTime: 200,
  realStartTime: Date.now(),
  playbackSpeed: '1x',
  isPaused: false,
  roleMode: 'candidate',
  groundTruthRevealed: false,
  telemetry: { latency: [], errors: [], saturation: [], traffic: [] },
  currentMetrics: null,
  logBuffer: [],
  logCursor: 0,
  mitigations: [],
  mitigationHistory: [],
  auditLog: [],
  rcaDraft: null,
  rubricScores: null,
  interviewerNotes: '',
  activeTab: 'terminal',
  selectedTimeRange: '5m',
  topologySelection: null,
} as IncidentState;

function withDerived(prev: IncidentState): ExtendedIncidentState {
  const vt = prev.virtualTime ?? 200;
  const formatted = formatVirtualTime(vt);
  return {
    ...prev,
    logs: prev.logBuffer ?? [],
    clock: { formatted },
    virtualTimeMs: vt * 1000,
    virtualTimeFormatted: formatted,
    severity: 'SEV-1',
    isRunning: !prev.isPaused,
  };
}

export function useSimulation() {
  const [rawState, setRawState] = useState<IncidentState>(BASE_STATE);
  const [scenarioId, setScenarioId] = useState<string>(BASE_STATE.scenarioId);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>('1x' as PlaybackSpeed);
  const [roleMode, setRoleMode] = useState<string>('candidate');
  const [revealGroundTruth, setRevealGroundTruth] = useState<boolean>(false);

  const dispatch = useCallback((action: unknown) => {
    if (typeof action === 'object' && action !== null && 'type' in action) {
      const t = String((action as { type?: unknown }).type ?? '');
      if (t === 'PAUSE') {
        setRawState((prev) => ({ ...prev, isPaused: true }));
        return;
      }
      if (t === 'RESUME') {
        setRawState((prev) => ({ ...prev, isPaused: false }));
        return;
      }
    }
    setRawState((prev) => ({
      ...prev,
      ...(typeof action === 'object' && action !== null ? (action as Partial<IncidentState>) : {}),
    }));
  }, []);

  const applyMitigation = useCallback(async (_mitigationId: string): Promise<void> => {
    const status: MitigationStatus = 'success';
    void status;
  }, []);

  const recordAuditEvent = useCallback(
    (event: {
      id?: string;
      timestamp?: number;
      realTimestamp?: number;
      virtualTime?: string;
      actor?: AuditEvent['actor'];
      type: string;
      payload: Record<string, unknown>;
    }) => {
      const full: AuditEvent = {
        id: event.id ?? crypto.randomUUID(),
        timestamp: event.timestamp ?? rawState.virtualTime,
        realTimestamp: event.realTimestamp ?? Date.now(),
        type: event.type as AuditEvent['type'],
        actor: event.actor ?? 'candidate',
        payload: event.payload,
      };
      setRawState((prev) => ({ ...prev, auditLog: [...prev.auditLog, full] }));
    },
    [rawState.virtualTime]
  );

  const state = withDerived(rawState);

  return {
    state,
    dispatch,
    applyMitigation,
    recordAuditEvent,
    logs: state.logs,
    scenarioId,
    setScenarioId,
    playbackSpeed,
    setPlaybackSpeed,
    roleMode,
    setRoleMode,
    revealGroundTruth,
    toggleRevealGroundTruth: () => setRevealGroundTruth((v) => !v),
    resetScenario: () => setRawState(BASE_STATE),
    exportScorecard: () => {},
  };
}

export default formatVirtualTime;