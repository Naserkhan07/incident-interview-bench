import React, { useState, useEffect, useCallback } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import type { AuditEvent } from '../types/incident';

interface RcaFormState {
  title: string;
  hypothesis: string;
  rootCause: string;
  impact: string;
  actionItems: string;
  lastSavedAt: number | null;
  isDirty: boolean;
}

interface RcaScratchpadProps {
  isInterviewerView?: boolean;
}

export const RcaScratchpad: React.FC<RcaScratchpadProps> = ({ isInterviewerView = false }) => {
  const { state, recordAuditEvent } = useSimulation();
  const [draft, setDraft] = useState<RcaFormState>({
    title: '',
    hypothesis: '',
    rootCause: '',
    impact: '',
    actionItems: '',
    lastSavedAt: null,
    isDirty: false,
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);

  const virtualTime = state.virtualTime;

  const formatVirtualTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `T+${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    if (state.rcaDraft) {
      setDraft({
        title: state.rcaDraft.title ?? '',
        hypothesis: state.rcaDraft.hypothesis ?? '',
        rootCause: state.rcaDraft.rootCause ?? '',
        impact: state.rcaDraft.impact ?? '',
        actionItems: state.rcaDraft.actionItems ?? '',
        lastSavedAt: state.rcaDraft.lastSavedAt ?? null,
        isDirty: false,
      });
      if (state.rcaDraft.lastSavedAt) {
        setLastSavedTime(formatVirtualTime(state.rcaDraft.lastSavedAt));
      }
    }
  }, [state.rcaDraft]);

  const handleChange = useCallback((field: keyof RcaFormState, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [field]: value,
      isDirty: true,
    }));
  }, []);

  const handleSave = useCallback(async () => {
    setSaveStatus('saving');
    try {
      const savedAt = virtualTime;
      const updatedDraft: RcaFormState = {
        ...draft,
        lastSavedAt: savedAt,
        isDirty: false,
      };

      const evt: AuditEvent = {
        id: crypto.randomUUID(),
        timestamp: savedAt,
        realTimestamp: Date.now(),
        type: 'rca_note',
        actor: isInterviewerView ? 'interviewer' : 'candidate',
        payload: { note: JSON.stringify(updatedDraft) },
      };
      recordAuditEvent(evt);

      setDraft(updatedDraft);
      setLastSavedTime(formatVirtualTime(savedAt));
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch (error) {
      console.error('Failed to save RCA draft:', error);
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, [draft, isInterviewerView, recordAuditEvent, virtualTime]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        if (draft.isDirty) {
          void handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft.isDirty, handleSave]);

  const getFieldError = (field: 'title' | 'hypothesis' | 'rootCause' | 'impact' | 'actionItems'): string | null => {
    const value = draft[field];
    if (value.trim().length === 0 && draft.isDirty) {
      const labels: Record<typeof field, string> = {
        title: 'Incident Title',
        hypothesis: 'Hypothesis',
        rootCause: 'Root Cause',
        impact: 'Impact',
        actionItems: 'Action Items',
      };
      return `${labels[field]} is required before saving`;
    }
    return null;
  };

  return (
    <div
      className="h-full flex flex-col bg-slate-950 border-l border-slate-800"
      data-testid="rca-scratchpad-container"
    >
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
          Post-Mortem &amp; RCA Scratchpad
        </h2>
        <div className="flex items-center gap-3">
          {lastSavedTime && (
            <span className="text-xs text-slate-500">Last saved: {lastSavedTime}</span>
          )}
          <button
            type="button"
            data-testid="rca-save-draft-btn"
            onClick={() => void handleSave()}
            disabled={!draft.isDirty || saveStatus === 'saving'}
            className="px-3 py-1.5 text-sm font-medium rounded-lg bg-amber-600 text-white disabled:bg-slate-800 disabled:text-slate-500"
            title="Save Draft (Ctrl+S)"
          >
            {saveStatus === 'saving'
              ? 'Saving...'
              : saveStatus === 'saved'
                ? 'Saved'
                : saveStatus === 'error'
                  ? 'Failed'
                  : 'Save Draft'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        <section className="space-y-2">
          <label htmlFor="rca-incident-title-input" className="block text-sm font-medium text-slate-300">
            Incident Title
          </label>
          <input
            data-testid="rca-incident-title-input"
            id="rca-incident-title-input"
            type="text"
            value={draft.title}
            onChange={(e) => handleChange('title', e.target.value)}
            placeholder="Black Friday Checkout Outage: Database Connection Pool Exhaustion"
            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
          />
          {getFieldError('title') && (
            <p className="text-xs text-red-400">{getFieldError('title')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-hypothesis-textarea" className="block text-sm font-medium text-slate-300">
            Initial Hypotheses &amp; Investigation Path
          </label>
          <textarea
            data-testid="rca-hypothesis-textarea"
            id="rca-hypothesis-textarea"
            value={draft.hypothesis}
            onChange={(e) => handleChange('hypothesis', e.target.value)}
            rows={4}
            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
          />
          {getFieldError('hypothesis') && (
            <p className="text-xs text-red-400">{getFieldError('hypothesis')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-root-cause-textarea" className="block text-sm font-medium text-slate-300">
            Root Cause Summary
          </label>
          <textarea
            data-testid="rca-root-cause-textarea"
            id="rca-root-cause-textarea"
            value={draft.rootCause}
            onChange={(e) => handleChange('rootCause', e.target.value)}
            rows={4}
            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
          />
          {getFieldError('rootCause') && (
            <p className="text-xs text-red-400">{getFieldError('rootCause')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-impact-textarea" className="block text-sm font-medium text-slate-300">
            Blast Radius &amp; Customer Impact
          </label>
          <textarea
            data-testid="rca-impact-textarea"
            id="rca-impact-textarea"
            value={draft.impact}
            onChange={(e) => handleChange('impact', e.target.value)}
            rows={3}
            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
          />
          {getFieldError('impact') && (
            <p className="text-xs text-red-400">{getFieldError('impact')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-action-items-textarea" className="block text-sm font-medium text-slate-300">
            Action Items &amp; Next Steps
          </label>
          <textarea
            data-testid="rca-action-items-textarea"
            id="rca-action-items-textarea"
            value={draft.actionItems}
            onChange={(e) => handleChange('actionItems', e.target.value)}
            rows={3}
            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
          />
          {getFieldError('actionItems') && (
            <p className="text-xs text-red-400">{getFieldError('actionItems')}</p>
          )}
        </section>

        {isInterviewerView && (
          <section className="space-y-2 border-t border-slate-800 pt-4">
            <h3 className="text-sm font-semibold text-slate-300">Interviewer Notes</h3>
            <p className="text-xs text-slate-500">
              Read-only view for interviewer evaluation. Candidate draft state is synchronized from the simulation.
            </p>
          </section>
        )}
      </div>
    </div>
  );
};