import React, { useState, useEffect, useCallback } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import { RCADraft, AuditEvent } from '../types/incident';

interface RcaScratchpadProps {
  isInterviewerView?: boolean;
}

export const RcaScratchpad: React.FC<RcaScratchpadProps> = ({ isInterviewerView = false }) => {
  const { state, dispatch, recordAuditEvent } = useSimulation();
  const [draft, setDraft] = useState<RCADraft>({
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

  useEffect(() => {
    if (scenario && state.rcaDraft) {
      setDraft(state.rcaDraft);
      if (state.rcaDraft.lastSavedAt) {
        setLastSavedTime(formatVirtualTime(state.rcaDraft.lastSavedAt));
      }
    }
  }, [scenario, state.rcaDraft]);

  const formatVirtualTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `T+${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleChange = useCallback((field: keyof RCADraft, value: string) => {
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
      const updatedDraft: RCADraft = {
        ...draft,
        lastSavedAt: savedAt,
        isDirty: false,
      };

      recordAuditEvent({
        type: 'RCA_DRAFT_SAVED',
        timestamp: savedAt,
        payload: { draft: updatedDraft },
      });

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

  const getFieldError = (field: keyof RCADraft): string | null => {
    const value = draft[field];
    if (typeof value === 'string' && value.trim().length === 0 && draft.isDirty) {
      const fieldNames: Record<keyof RCADraft, string> = {
        incidentTitle: 'Incident Title',
        hypothesis: 'Hypothesis',
        rootCause: 'Root Cause',
        impact: 'Impact',
        actionItems: 'Action Items',
        lastSavedAt: '',
        isDirty: '',
      };
      return `${fieldNames[field]} is required before saving`;
    }
    return null;
  };

  const hasAnyContent = Object.values(draft).some(
    (v, i) => typeof v === 'string' && v.trim().length > 0 && i < 5
  );

  return (
    <div
      className="h-full flex flex-col bg-slate-950 border-l border-slate-800"
      data-testid="rca-scratchpad-container"
    >
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
          <svg className="w-5 h-5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          Post-Mortem & RCA Scratchpad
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
            {saveStatus === 'saved' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>}
            {saveStatus === 'error' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>}
            {saveStatus === 'idle' && <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>}
            <span>{saveStatus === 'saving' ? 'Saving...' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Failed' : 'Save Draft'}</span>
            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-xs bg-slate-900 rounded border border-slate-700">Ctrl+S</kbd>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6" onKeyDown={handleKeyDown}>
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
            placeholder="e.g., Black Friday Checkout Outage: Database Connection Pool Exhaustion"
            className={`w-full px-3 py-2 bg-slate-900 border rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors ${
              getFieldError('incidentTitle') ? 'border-red-500' : 'border-slate-700'
            }`}
          />
          {getFieldError('incidentTitle') && (
            <p className="text-xs text-red-400">{getFieldError('incidentTitle')}</p>
          )}
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-hypothesis-textarea" className="block text-sm font-medium text-slate-300">
            Initial Hypotheses & Investigation Path
          </label>
          <textarea
            data-testid="rca-hypothesis-textarea"
            id="rca-hypothesis-textarea"
            value={draft.hypothesis}
            onChange={(e) => handleChange('hypothesis', e.target.value)}
            placeholder="Document your initial hypotheses, what you checked first, and the investigation path you followed. Include timestamps (T+MM:SS) for key observations."
            rows={5}
            className={`w-full px-3 py-2 bg-slate-900 border rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors resize-y min-h-[100px] ${
              getFieldError('hypothesis') ? 'border-red-500' : 'border-slate-700'
            }`}
          />
          {getFieldError('hypothesis') && (
            <p className="text-xs text-red-400">{getFieldError('hypothesis')}</p>
          )}
          <p className="text-xs text-slate-500">
            Example: "At T+02:15 observed P99 latency &gt;8s on checkout-svc. Hypothesized DB connection pool exhaustion. Verified via kubectl top pods showing postgres-primary CPU at 15% but connections at 200/200..."
          </p>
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
            placeholder="Detailed explanation of the defect, including the specific component, code change, or configuration that caused the failure."
            rows={5}
            className={`w-full px-3 py-2 bg-slate-900 border rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors resize-y min-h-[100px] ${
              getFieldError('rootCause') ? 'border-red-500' : 'border-slate-700'
            }`}
          />
          {getFieldError('rootCause') && (
            <p className="text-xs text-red-400">{getFieldError('rootCause')}</p>
          )}
          <p className="text-xs text-slate-500">
            Example: "Deployment v2.4.1 of analytics-sync (T-18m) introduced unclosed read-only DB handles in a goroutine leak. Each sync batch acquired a connection but failed to return it on context deadline exceeded..."
          </p>
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-impact-textarea" className="block text-sm font-medium text-slate-300">
            Blast Radius & Customer Impact
          </label>
          <textarea
            data-testid="rca-impact-textarea"
            id="rca-impact-textarea"
            value={draft.impact}
            onChange={(e) => handleChange('impact', e.target.value)}
            placeholder="Document affected services, estimated customer impact, revenue loss, SLA breaches, and any downstream dependencies."
            rows={4}
            className={`w-full px-3 py-2 bg-slate-900 border rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors resize-y min-h-[80px] ${
              getFieldError('impact') ? 'border-red-500' : 'border-slate-700'
            }`}
          />
          {getFieldError('impact') && (
            <p className="text-xs text-red-400">{getFieldError('impact')}</p>
          )}
          <p className="text-xs text-slate-500">
            Example: "Checkout service 503 rate peaked at 38.2% for 22 minutes. Estimated 12,400 failed transactions. Payment gateway cascade failures affected 3 downstream partners..."
          </p>
        </section>

        <section className="space-y-2">
          <label htmlFor="rca-action-items-textarea" className="block text-sm font-medium text-slate-300">
            Action Items & Prevention
          </label>
          <textarea
            data-testid="rca-action-items-textarea"
            id="rca-action-items-textarea"
            value={draft.actionItems}
            onChange={(e) => handleChange('actionItems', e.target.value)}
            placeholder="Short-term fixes, long-term preventive measures, monitoring improvements, and process changes. Use checkbox format for tracking."
            rows={6}
            className={`w-full px-3 py-2 bg-slate-900 border rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors resize-y min-h-[120px] font-mono text-sm ${
              getFieldError('actionItems') ? 'border-red-500' : 'border-slate-700'
            }`}
          />
          {getFieldError('actionItems') && (
            <p className="text-xs text-red-400">{getFieldError('actionItems')}</p>
          )}
          <p className="text-xs text-slate-500">
            Example: "- [ ] Add connection pool leak detection alert (P99 connections &gt; 180)\n- [ ] Implement goroutine leak detection in CI for analytics-sync\n- [ ] Add stale-while-revalidate circuit breaker at API gateway\n- [ ] Run chaos experiment: connection pool exhaustion scenario quarterly"
          </p>
        </section>

        {isInterviewerView && (
          <section className="space-y-2 pt-4 border-t border-slate-800">
            <label className="block text-sm font-medium text-slate-300">
              Interviewer Private Notes (Not visible to candidate)
            </label>
            <textarea
              value={state.interviewerNotes || ''}
              onChange={(e) => dispatch({ type: 'SET_INTERVIEWER_NOTES', payload: e.target.value })}
              placeholder="Private assessment notes, rubric scoring rationale, follow-up questions..."
              rows={4}
              className="w-full px-3 py-2 bg-slate-900/50 border border-slate-700 rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-colors resize-y min-h-[80px]"
            />
          </section>
        )}

        {!hasAnyContent && (
          <div className="text-center py-12 text-slate-500">
            <svg className="mx-auto mb-3 w-12 h-12 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <p className="text-lg font-medium">Start documenting your investigation</p>
            <p className="mt-1">Record hypotheses, evidence, and findings as you triage the incident. Your draft auto-saves to the audit trail.</p>
            <div className="mt-4 text-xs text-slate-600 space-y-1">
              <p>Shortcuts: <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">Ctrl+S</kbd> to save</p>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 border-t border-slate-800 bg-slate-950/50">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Incident Time: {formatVirtualTime(virtualTime)}
            </span>
            <span className="flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Scenario: {scenario?.name || 'Unknown'}
            </span>
          </div>
          <span className={`flex items-center gap-1.5 ${draft.isDirty ? 'text-amber-400' : 'text-emerald-400'}`}>
            <span className={`w-2 h-2 rounded-full ${draft.isDirty ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
            {draft.isDirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
        </div>
      </div>
    </div>
  );
};

export default RcaScratchpad;