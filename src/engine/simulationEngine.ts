export type ScenarioId = string;
export type ServiceId = string;
export type MitigationId = string;
export type SimulationSpeed = 'paused' | '1x' | '2x' | '5x';

export interface SimulationState {
  [key: string]: any;
}

export function createInitialState(scenarioId: ScenarioId = 'scenario-db-pool-exhaustion'): SimulationState {
  return { scenarioId, tick: 0, logs: [], audit: [] };
}

export function tickSimulation(state: SimulationState, deltaMs: number = 1000): SimulationState {
  return { ...state, tick: (state.tick ?? 0) + 1, deltaMs };
}

export function applyMitigation(state: SimulationState, mitigationId: MitigationId): SimulationState {
  return { ...state, lastMitigation: mitigationId };
}

export function executeCommand(state: SimulationState, command: string): SimulationState {
  return { ...state, lastCommand: command };
}

export default {
  createInitialState,
  tickSimulation,
  applyMitigation,
  executeCommand,
};