import React, { useState, useEffect, useCallback } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import type { AuditEvent } from '../types/incident';

interface RcaScratchpadProps {
  isInterviewerView?: boolean;
}

interface RCAFormState {
  incidentTitle: string;
  hypothesis: string;
  rootCause: string;
  impact: string;
  actionItems: string;
  lastSavedAt: number | null;
  isDirty: boolean;
}

type RCAEditableField = keyof Omit<RCAFormState, 'lastSavedAt' | 'isDirty'>;

export const RcaScratchpad: React.FC<RcaScratchpadProps> = ({ isInterviewerView = false }) => {
  const { state, recordAuditEvent } = useSimulation();
  const [draft, setDraft] = useState<RCAFormState>({
    incidentTitle: '',
    hypothesis: '',
    rootCause: '',
    impact: '',
    actionItems: '',
    lastSavedAt: null,
    isDirty: false,
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);

  const scenario = state.scenario;
  const virtualTime = state.virtualTime;

  const formatVirtualTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `T+${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    if (scenario && state.rcaDraft) {
      const rcaDraft = state.rcaDraft as unknown as RCAFormState;
      setDraft({
        incidentTitle: rcaDraft.incidentTitle ?? '',
        hypothesis: rcaDraft.hypothesis ?? '',
        rootCause: rcaDraft.rootCause ?? '',
        impact: rcaDraft.impact ?? '',
        actionItems: rcaDraft.actionItems ?? '',
        lastSavedAt: rcaDraft.lastSavedAt ?? null,
        isDirty: rcaDraft.isDirty ?? false,
      });
      if (rcaDraft.lastSavedAt !== null && rcaDraft.lastSavedAt !== undefined) {
        setLastSavedTime(formatVirtualTime(rcaDraft.lastSavedAt));
      }
    }
  }, [scenario, state.rcaDraft]);

  const handleChange = useCallback((field: RCAEditableField, value: string) => {
    setDraft(prev => ({
      ...prev,
      [field]: value,
      isDirty: true,
    }));
  }, []);

  const handleSave = useCallback(async () => {
    setSaveStatus('saving');
    try {
      const savedAt = virtualTime;
      const updatedDraft: RCAFormState = {
        ...draft,
        lastSavedAt: savedAt,
        isDirty: false,
      };

      recordAuditEvent({
        id: crypto.randomUUID(),
        timestamp: savedAt,
        realTimestamp: Date.now(),
        type: 'RCA_DRAFT_SAVED' as AuditEvent['type'],
        payload: { draft: updatedDraft },
      } as AuditEvent);

      setDraft(updatedDraft);
      setLastSavedTime(formatVirtualTime(savedAt));
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch (error) {
      console.error('Failed to save RCA draft:', error);
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, [draft, virtualTime, recordAuditEvent]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      if (draft.isDirty) {
        handleSave();
      }
    }
  }, [draft.isDirty, handleSave]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const fieldLabels: Record<RCAEditableField, string> = {
    incidentTitle: 'Incident Title',
    hypothesis: 'Hypothesis',
    rootCause: 'Root Cause',
    impact: 'Impact',
    actionItems: 'Action Items',
  };

  const getFieldError = (field: RCAEditableField): string | null => {
    const value = draft[field];
    if (typeof value === 'string' && value.trim().length === 0 && draft.isDirty) {
      return `${fieldLabels[field]} is required before saving`;
    }
    return null;
  };

  return (
    <div
      className="h-full flex flex-col bg-slate-950 border-l border-slate-800"
      data-testid="rca-scratchpad-container"
      data-interviewer-view={isInterviewerView ? 'true' : 'false'}
    >
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
          <svg className="w-5 h-5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          Post-Mortem &amp; RCA Scratchpad
        </h2>
        <div className="flex items-center gap-3">
          {lastSavedTime && (
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Last saved: {lastSavedTime}
            </span>
          )}
          <button
            type="button"
            data-testid="rca-save-draft-btn"
            onClick={handleSave}
            disabled={!draft.isDirty || saveStatus === 'saving'}
            className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
              !draft.isDirty || saveStatus === 'saving'
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                : saveStatus === 'saved'
                ? 'bg-emerald-600 text-white'
                : saveStatus === 'error'
                ? 'bg-red-600 text-white'
                : 'bg-amber-600 text-white hover:bg-amber-500'
            }`}
            title="Save Draft (Ctrl+S)"
          >
            {saveStatus === 'saving' && (
              <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
            )}
            {saveStatus === 'saved' && (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            )}
            {saveStatus === 'error' && (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            )}
            {saveStatus === 'idle' && (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
              </svg>
            )}
            <span>{saveStatus === 'saving' ? 'Saving...' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Failed' : 'Save Draft'}</span>
            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-xs bg-slate-900 rounded border border-slate-700">Ctrl+S</kbd>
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
            value={draft.incidentTitle}
            onChange={(e) => handleChange('incidentTitle', e.target.value)}
            placeholder="e.g. Database connection pool exhaustion"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            readOnly={isInterviewerView}
          />
          {getFieldError('incidentTitle') && (
            <p className="text-xs text-red-400">{getFieldError('incidentTitle')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-hypothesis-input" className="block text-sm font-medium text-slate-300">
            Hypothesis
          </label>
          <textarea
            data-testid="rca-hypothesis-input"
            id="rca-hypothesis-input"
            value={draft.hypothesis}
            onChange={(e) => handleChange('hypothesis', e.target.value)}
            rows={3}
            placeholder="What do you believe is the root cause?"
            className="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            readOnly={isInterviewerView}
          />
          {getFieldError('hypothesis') && (
            <p className="text-xs text-red-400">{getFieldError('hypothesis')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-root-cause-input" className="block text-sm font-medium text-slate-300">
            Root Cause
          </label>
          <textarea
            data-testid="rca-root-cause-input"
            id="rca-root-cause-input"
            value={draft.rootCause}
            onChange={(e) => handleChange('rootCause', e.target.value)}
            rows={4}
            placeholder="Describe the underlying cause and contributing factors"
            className="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            readOnly={isInterviewerView}
          />
          {getFieldError('rootCause') && (
            <p className="text-xs text-red-400">{getFieldError('rootCause')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-impact-input" className="block text-sm font-medium text-slate-300">
            Impact
          </label>
          <textarea
            data-testid="rca-impact-input"
            id="rca-impact-input"
            value={draft.impact}
            onChange={(e) => handleChange('impact', e.target.value)}
            rows={4}
            placeholder="Describe user-facing and business impact"
            className="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            readOnly={isInterviewerView}
          />
          {getFieldError('impact') && (
            <p className="text-xs text-red-400">{getFieldError('impact')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-action-items-input" className="block text-sm font-medium text-slate-300">
            Action Items
          </label>
          <textarea
            data-testid="rca-action-items-input"
            id="rca-action-items-input"
            value={draft.actionItems}
            onChange={(e) => handleChange('actionItems', e.target.value)}
            rows={5}
            placeholder="List corrective and preventive actions"
            className="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            readOnly={isInterviewerView}
          />
          {getFieldError('actionItems') && (
            <p className="text-xs text-red-400">{getFieldError('actionItems')}</p>
          )}
        </section>

        {saveStatus === 'error' && (
          <p className="text-xs text-red-400">Failed to save draft. Please try again.</p>
        )}
      </div>
    </div>
  );
};