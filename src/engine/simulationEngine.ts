import { PlaybackSpeed, RoleMode, AuditEvent, LogEntry } from '../types/incident';

export type ScenarioId = string;
export type ServiceId = string;
export type MitigationId = string;
export type SimulationSpeed = PlaybackSpeed;

export interface SimulationState {
  scenarioId: ScenarioId;
  tick: number;
  deltaMs?: number;
  logs: LogEntry[];
  audit: AuditEvent[];
  playbackSpeed: PlaybackSpeed;
  roleMode: RoleMode;
  lastMitigation?: MitigationId;
  lastCommand?: string;
  // Allow extensions without breaking type checking
  [key: string]: unknown;
}

/**
 * Creates a fresh simulation state for the given scenario.
 * Uses sensible defaults for playback speed and role mode.
 */
export function createInitialState(
  scenarioId: ScenarioId = 'scenario-db-pool-exhaustion',
  playbackSpeed: PlaybackSpeed = '1x',
  roleMode: RoleMode = 'candidate'
): SimulationState {
  return {
    scenarioId,
    tick: 0,
    logs: [],
    audit: [],
    playbackSpeed,
    roleMode,
  };
}

/**
 * Advances the simulation by one tick.
 * `deltaMs` represents the virtual time elapsed for this tick.
 */
export function tickSimulation(state: SimulationState, deltaMs: number = 1000): SimulationState {
  const nextTick = (state.tick ?? 0) + 1;
  return {
    ...state,
    tick: nextTick,
    deltaMs,
  };
}

/**
 * Records a mitigation action in the simulation state.
 */
export function applyMitigation(state: SimulationState, mitigationId: MitigationId): SimulationState {
  return {
    ...state,
    lastMitigation: mitigationId,
  };
}

/**
 * Records a command execution in the simulation state.
 */
export function executeCommand(state: SimulationState, command: string): SimulationState {
  return {
    ...state,
    lastCommand: command,
  };
}

/**
 * Appends an audit event to the simulation's audit log.
 */
export function recordAuditEvent(state: SimulationState, event: AuditEvent): SimulationState {
  const newAudit = Array.isArray(state.audit) ? [...state.audit, event] : [event];
  return {
    ...state,
    audit: newAudit,
  };
}

/**
 * Updates the playback speed of the simulation.
 */
export function setPlaybackSpeed(state: SimulationState, speed: PlaybackSpeed): SimulationState {
  return {
    ...state,
    playbackSpeed: speed,
  };
}

/**
 * Updates the role mode (candidate / interviewer) of the simulation.
 */
export function setRoleMode(state: SimulationState, mode: RoleMode): SimulationState {
  return {
    ...state,
    roleMode: mode,
  };
}

export default {
  createInitialState,
  tickSimulation,
  applyMitigation,
  executeCommand,
  recordAuditEvent,
  setPlaybackSpeed,
  setRoleMode,
};