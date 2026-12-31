import React, { useCallback, useMemo } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import { SCENARIOS, DEFAULT_SCENARIO_ID } from '../data/scenarioCatalog';
import { ScenarioId, PlaybackSpeed, RoleMode, IncidentState } from '../types/incident';
import { formatVirtualTime } from '../engine/simulationEngine';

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

  const currentScenario = useMemo(() => SCENARIOS.find(s => s.id === scenarioId) ?? SCENARIOS[0], [scenarioId]);

  const handleScenarioChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setScenarioId(e.target.value as ScenarioId);
  }, [setScenarioId]);

  const handlePlayPause = useCallback(() => {
    dispatch({ type: state.isRunning ? 'PAUSE' : 'RESUME' });
  }, [dispatch, state.isRunning]);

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

  const clockDisplay = formatVirtualTime(state.virtualTimeMs);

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
            color: state.severity === 'critical' ? '#f85149' : state.severity === 'warning' ? '#d29922' : '#3fb950',
          }}
          role="timer"
          aria-live="polite"
          aria-label={`Virtual incident time: ${clockDisplay}`}
        >
          <span className="clock-label" style={{ color: '#8b949e' }}>T+</span>
          <span className="clock-value">{clockDisplay}</span>
          <span
            className="clock-status"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: state.isRunning ? '#3fb950' : '#8b949e',
              animation: state.isRunning ? 'pulse 1.5s ease-in-out infinite' : 'none',
            }}
            aria-hidden="true"
          />
        </div>
      </div>

      <div className="topbar-center" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          type="button"
          data-testid="playback-play-pause-btn"
          onClick={handlePlayPause}
          aria-label={state.isRunning ? 'Pause simulation' : 'Resume simulation'}
          aria-pressed={state.isRunning}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '36px',
            height: '36px',
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '6px',
            color: '#e6edf3',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = '#21262d')}
          onMouseLeave={e => (e.currentTarget.style.background = '#161b22')}
        >
          {state.isRunning ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <rect x="3" y="3" width="4" height="10" />
              <rect x="9" y="3" width="4" height="10" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M4 3v10l8-5-8-5z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          data-testid="playback-speed-toggle-btn"
          onClick={handleSpeedCycle}
          aria-label={`Playback speed: ${playbackSpeed}. Click to cycle.`}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: '56px',
            height: '36px',
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '6px',
            color: '#e6edf3',
            fontFamily: 'inherit',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = '#21262d')}
          onMouseLeave={e => (e.currentTarget.style.background = '#161b22')}
        >
          {playbackSpeed}
        </button>
      </div>

      <div className="topbar-right" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div className="triage-score" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0 8px' }}>
          <span style={{ color: '#8b949e', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Score</span>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '18px',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: state.score >= 70 ? '#3fb950' : state.score >= 40 ? '#d29922' : '#f85149',
            }}
          >
            {state.score}
          </span>
          <span style={{ color: '#8b949e', fontSize: '11px' }}>/100</span>
        </div>

        <div className="role-toggle" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label
            htmlFor="role-mode-toggle"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <span style={{ color: '#8b949e', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>View</span>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type="checkbox"
                id="role-mode-toggle"
                checked={roleMode === 'interviewer'}
                onChange={handleRoleToggle}
                data-testid="role-mode-toggle-switch"
                style={{
                  position: 'absolute',
                  opacity: 0,
                  width: 0,
                  height: 0,
                }}
              />
              <span
                className="toggle-track"
                style={{
                  display: 'block',
                  width: '56px',
                  height: '24px',
                  background: roleMode === 'interviewer' ? '#238636' : '#30363d',
                  borderRadius: '12px',
                  border: '1px solid #30363d',
                  transition: 'all 0.15s ease',
                  position: 'relative',
                }}
                aria-hidden="true"
              >
                <span
                  className="toggle-thumb"
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: roleMode === 'interviewer' ? '30px' : '2px',
                    width: '20px',
                    height: '20px',
                    background: '#e6edf3',
                    borderRadius: '50%',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                    transition: 'left 0.15s ease',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {roleMode === 'interviewer' ? (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" style={{ color: '#238636' }}>
                      <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0z" />
                      <path d="M5.5 8.5a.75.75 0 0 1 1.06-1.06l2.5 2.5a.75.75 0 0 1 0 1.06l-3.75 3.75a.75.75 0 0 1-1.06-1.06L7.94 10 5.5 7.56a.75.75 0 0 1 0-1.06z" />
                    </svg>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" style={{ color: '#8b949e' }}>
                      <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0z" />
                      <path d="M5.5 8.5a.75.75 0 0 1 1.06-1.06l2.5 2.5a.75.75 0 0 1 0 1.06l-3.75 3.75a.75.75 0 0 1-1.06-1.06L7.94 10 5.5 7.56a.75.75 0 0 1 0-1.06z" />
                    </svg>
                  )}
                </span>
              </span>
            </div>
            <span
              style={{
                color: roleMode === 'interviewer' ? '#58a6ff' : '#8b949e',
                fontWeight: 500,
                fontSize: '12px',
                minWidth: '80px',
                textAlign: 'left',
              }}
            >
              {roleMode === 'interviewer' ? 'Interviewer' : 'Candidate'}
            </span>
          </label>
        </div>

        {roleMode === 'interviewer' && (
          <button
            type="button"
            data-testid="reveal-ground-truth-btn"
            onClick={toggleRevealGroundTruth}
            aria-label={revealGroundTruth ? 'Hide ground truth' : 'Reveal ground truth'}
            aria-pressed={revealGroundTruth}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              background: revealGroundTruth ? '#238636' : '#161b22',
              border: '1px solid #30363d',
              borderRadius: '6px',
              color: '#e6edf3',
              fontFamily: 'inherit',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={e => {
              if (!revealGroundTruth) e.currentTarget.style.background = '#21262d';
            }}
            onMouseLeave={e => {
              if (!revealGroundTruth) e.currentTarget.style.background = '#161b22';
            }}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 1 0 4.95 11.95l-1.06-1.06A5.5 5.5 0 1 1 8 2.5V1zm0 1.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4zm0 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" />
            </svg>
            {revealGroundTruth ? 'Hide Solution' : 'Reveal Solution'}
          </button>
        )}

        <button
          type="button"
          data-testid="reset-scenario-btn"
          onClick={handleReset}
          aria-label="Reset scenario to initial state"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: '6px',
            color: '#e6edf3',
            fontFamily: 'inherit',
            fontSize: '11px',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = '#21262d')}
          onMouseLeave={e => (e.currentTarget.style.background = '#161b22')}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0zm1.5 7.5a.75.75 0 0 1 .75.75v2.5a.75.75 0 0 1-1.5 0v-2.5A.75.75 0 0 1 9.5 9h-3a.75.75 0 0 1 0-1.5h3z" />
            <path d="M12.5 4.5a.75.75 0 0 0-1.5 0v2.5h-2.5a.75.75 0 0 0 0 1.5h2.5v2.5a.75.75 0 0 0 1.5 0v-2.5h2.5a.75.75 0 0 0 0-1.5h-2.5v-2.5z" />
          </svg>
          Reset
        </button>

        <button
          type="button"
          data-testid="export-scorecard-btn"
          onClick={handleExport}
          aria-label="Export interview scorecard"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            background: '#238636',
            border: '1px solid #2ea043',
            borderRadius: '6px',
            color: '#ffffff',
            fontFamily: 'inherit',
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = '#2ea043')}
          onMouseLeave={e => (e.currentTarget.style.background = '#238636')}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0zm.75 10.5a.75.75 0 0 1-1.5 0v-4.5a.75.75 0 0 1 1.5 0v4.5zm0-7a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0z" />
          </svg>
          Export
        </button>
      </div>

      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.6; transform: scale(0.9); }
        }
        .topbar select:focus,
        .topbar button:focus {
          outline: 2px solid #58a6ff;
          outline-offset: 2px;
        }
        .topbar select:focus:not(:focus-visible),
        .topbar button:focus:not(:focus-visible) {
          outline: none;
        }
        .topbar select:focus-visible,
        .topbar button:focus-visible {
          outline: 2px solid #58a6ff;
          outline-offset: 2px;
        }
      `}</style>
    </header>
  );
}