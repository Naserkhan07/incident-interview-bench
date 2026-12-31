import React, { useCallback } from 'react';
import formatVirtualTime, { useSimulation } from '../hooks/useSimulation';
import { SCENARIOS } from '../data/scenarioCatalog';
import { ScenarioId, PlaybackSpeed } from '../types/incident';

export default function TopBar(): JSX.Element {
  const {
    state,
    dispatch,
    scenarioId,
    setScenarioId,
    playbackSpeed,
    setPlaybackSpeed,
    roleMode,
    setRoleMode,
    revealGroundTruth,
    toggleRevealGroundTruth,
    resetScenario,
    exportScorecard,
  } = useSimulation();

  const handleScenarioChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setScenarioId(e.target.value as ScenarioId);
  }, [setScenarioId]);

  const handlePlayPause = useCallback(() => {
    dispatch({ type: (!state.isPaused) ? 'PAUSE' : 'RESUME' });
  }, [dispatch, (!state.isPaused)]);

  const handleSpeedCycle = useCallback(() => {
    const speeds: PlaybackSpeed[] = ['1x', '2x', '5x'];
    const currentIndex = speeds.indexOf(playbackSpeed);
    const nextIndex = (currentIndex + 1) % speeds.length;
    setPlaybackSpeed(speeds[nextIndex]);
  }, [playbackSpeed, setPlaybackSpeed]);

  const handleRoleToggle = useCallback(() => {
    setRoleMode(roleMode === 'candidate' ? 'interviewer' : 'candidate');
  }, [roleMode, setRoleMode]);

  const handleReset = useCallback(() => {
    if (window.confirm('Reset scenario to T+00:00? This will clear all progress and audit history.')) {
      resetScenario();
    }
  }, [resetScenario]);

  const handleExport = useCallback(() => {
    exportScorecard();
  }, [exportScorecard]);

  const clockDisplay = formatVirtualTime((state.virtualTimeMs ?? state.virtualTime * 1000));
  const normalizedSeverity = String((state.severity ?? 'SEV-1')).toLowerCase();
  const clockColor =
    normalizedSeverity === 'critical' ||
    normalizedSeverity === 'fatal' ||
    normalizedSeverity === 'error'
      ? '#f85149'
      : normalizedSeverity === 'warning' || normalizedSeverity === 'warn'
        ? '#d29922'
        : '#3fb950';

  return (
    <header
      className="topbar"
      role="banner"
      data-testid="topbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: '48px',
        padding: '0 16px',
        background: '#0d1117',
        borderBottom: '1px solid #30363d',
        fontFamily: '"JetBrains Mono", "Fira Code", monospace',
        fontSize: '12px',
        color: '#e6edf3',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}
    >
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <label htmlFor="scenario-selector" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: '#8b949e', fontWeight: 500 }}>Scenario:</span>
          <select
            id="scenario-selector"
            value={scenarioId}
            onChange={handleScenarioChange}
            data-testid="scenario-selector-dropdown"
            style={{
              background: '#161b22',
              border: '1px solid #30363d',
              borderRadius: '4px',
              color: '#e6edf3',
              padding: '4px 8px',
              fontFamily: 'inherit',
              fontSize: '12px',
              cursor: 'pointer',
              minWidth: '280px',
            }}
          >
            {SCENARIOS.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <div
          className="clock-display"
          data-testid="incident-clock-display"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '4px 12px',
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: '14px',
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
            color: clockColor,
          }}
          role="timer"
          aria-live="polite"
          aria-label={`Virtual incident time: ${clockDisplay}`}
        >
          <span className="clock-label" style={{ color: '#8b949e', fontSize: '11px', fontWeight: 400 }}>
            T+
          </span>
          <span>{clockDisplay}</span>
        </div>
      </div>

      <div className="topbar-right" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          type="button"
          data-testid="play-pause-button"
          onClick={handlePlayPause}
          style={{
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          {(!state.isPaused) ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          data-testid="speed-cycle-button"
          onClick={handleSpeedCycle}
          style={{
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          {playbackSpeed}
        </button>

        <button
          type="button"
          data-testid="role-toggle-button"
          onClick={handleRoleToggle}
          style={{
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          {roleMode === 'candidate' ? 'Candidate' : 'Interviewer'}
        </button>

        <button
          type="button"
          data-testid="reveal-ground-truth-toggle"
          onClick={toggleRevealGroundTruth}
          style={{
            background: revealGroundTruth ? '#238636' : '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          {revealGroundTruth ? 'Hide Truth' : 'Reveal Truth'}
        </button>

        <button
          type="button"
          data-testid="reset-scenario-button"
          onClick={handleReset}
          style={{
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          Reset
        </button>

        <button
          type="button"
          data-testid="export-scorecard-button"
          onClick={handleExport}
          style={{
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '4px',
            color: '#e6edf3',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '12px',
          }}
        >
          Export
        </button>
      </div>
    </header>
  );
}