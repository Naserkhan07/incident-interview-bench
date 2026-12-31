import React, { useState, useMemo, useCallback } from 'react';
import { RubricScores, RubricItemId, RubricLevel, AuditEvent, RUBRIC_ITEMS, RUBRIC_WEIGHTS } from '../types/incident';

interface InterviewerRubricProps {
  scores: RubricScores;
  onScoreChange: (itemId: RubricItemId, level: RubricLevel) => void;
  privateNotes: string;
  onPrivateNotesChange: (notes: string) => void;
  auditTrail: AuditEvent[];
  isInterviewerView: boolean;
}

const LEVEL_LABELS: Record<RubricLevel, { label: string; description: string; color: string }> = {
  1: { label: 'Unsatisfactory', description: 'Misses key signals; reactive only', color: 'bg-red-600' },
  2: { label: 'Senior', description: 'Identifies root cause; executes standard runbook', color: 'bg-amber-500' },
  3: { label: 'Staff+', description: 'Anticipates blast radius; designs systemic fix', color: 'bg-emerald-500' },
};

const WEIGHT_PERCENTAGES: Record<RubricItemId, number> = {
  telemetry: 25,
  hypothesis: 25,
  blastRadius: 30,
  rca: 20,
};

export default function InterviewerRubric({
  scores,
  onScoreChange,
  privateNotes,
  onPrivateNotesChange,
  auditTrail,
  isInterviewerView,
}: InterviewerRubricProps) {
  const [expandedItems, setExpandedItems] = useState<Set<RubricItemId>>(new Set(RUBRIC_ITEMS.map((i) => i.id)));

  const toggleExpanded = useCallback((id: RubricItemId) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const totalScore = useMemo(() => {
    let weightedSum = 0;
    let totalWeight = 0;
    (Object.keys(scores) as RubricItemId[]).forEach((id) => {
      const weight = WEIGHT_PERCENTAGES[id];
      weightedSum += scores[id] * weight;
      totalWeight += weight;
    });
    return totalWeight > 0 ? Math.round(weightedSum / totalWeight * 100) / 100 : 0;
  }, [scores]);

  const overallRating = useMemo(() => {
    if (totalScore >= 2.5) return { label: 'Staff+', color: 'text-emerald-400', bg: 'bg-emerald-900/30' };
    if (totalScore >= 1.8) return { label: 'Senior', color: 'text-amber-400', bg: 'bg-amber-900/30' };
    return { label: 'Unsatisfactory', color: 'text-red-400', bg: 'bg-red-900/30' };
  }, [totalScore]);

  if (!isInterviewerView) {
    return (
      <div data-testid="interviewer-rubric-container" className="h-full flex flex-col items-center justify-center text-slate-500 p-8">
        <svg className="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
        <p className="text-lg font-medium">Interviewer View Required</p>
        <p className="text-sm mt-1">Switch to Interviewer mode in the top bar to access the evaluation rubric.</p>
      </div>
    );
  }

  return (
    <div data-testid="interviewer-rubric-container" className="h-full flex flex-col overflow-hidden bg-slate-950">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 bg-slate-900/50">
        <h2 className="text-slate-100 font-semibold text-lg flex items-center gap-2">
          <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Interviewer Evaluation Rubric
        </h2>
        <div className={overallRating.bg + ' px-3 py-1 rounded-full'}>
          <span className={overallRating.color + ' font-mono font-bold text-sm'}>
            Overall: {overallRating.label} ({totalScore.toFixed(2)}/3.00)
          </span>
        </div>
      </div>

      {/* Rubric Items */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {RUBRIC_ITEMS.map((item) => {
          const currentScore = scores[item.id];
          const weight = WEIGHT_PERCENTAGES[item.id];
          const isExpanded = expandedItems.has(item.id);
          const levelInfo = LEVEL_LABELS[currentScore];

          return (
            <div key={item.id} className="bg-slate-900/50 border border-slate-800 rounded-lg overflow-hidden">
              <button
                onClick={() => toggleExpanded(item.id)}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-slate-800/50 transition-colors text-left"
                aria-expanded={isExpanded}
              >
                <div className="flex items-center gap-3">
                  <svg className="w-6 h-6 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} />
                  </svg>
                  <div>
                    <h3 className="text-slate-100 font-medium">{item.title}</h3>
                    <p className="text-slate-500 text-xs">{item.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className={`px-2 py-0.5 rounded text-xs font-mono font-medium ${levelInfo.color} text-slate-900`}>
                    L{currentScore} - {levelInfo.label}
                  </span>
                  <span className="text-slate-500 text-xs font-mono">{weight}% weight</span>
                  <svg
                    className={`w-5 h-5 text-slate-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>

              {isExpanded && (
                <div className="border-t border-slate-800 p-4 space-y-4 bg-slate-950/50">
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((level) => {
                      const info = LEVEL_LABELS[level];
                      const isSelected = currentScore === level;
                      return (
                        <button
                          key={level}
                          onClick={() => onScoreChange(item.id, level as RubricLevel)}
                          data-testid={`rubric-score-${item.id}`}
                          className={`relative px-3 py-3 rounded-lg text-center transition-all ${
                            isSelected
                              ? `${info.color} text-slate-900 shadow-lg shadow-${info.color.replace('bg-', '')}/30 ring-2 ring-offset-2 ring-offset-slate-950 ring-${info.color.replace('bg-', '')}`
                              : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                          }`}
                        >
                          <div className="font-mono text-lg font-bold">L{level}</div>
                          <div className="text-xs font-medium mt-1">{info.label}</div>
                          <div className="text-[10px] text-slate-500 mt-1 line-clamp-2">{info.description}</div>
                          {isSelected && (
                            <div className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-slate-900 flex items-center justify-center">
                              <svg className="w-3 h-3 text-slate-900" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <details className="group">
                    <summary className="cursor-pointer text-slate-400 text-sm hover:text-slate-200 flex items-center gap-2">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Scoring Guidance
                    </summary>
                    <div className="mt-3 p-3 bg-slate-800/50 rounded-lg text-slate-300 text-sm space-y-2">
                      {item.guidance.map((g, idx) => (
                        <div key={idx} className="flex gap-2">
                          <span className="text-emerald-400">▸</span>
                          <span>{g}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              )}
            </div>
          );
        })}

        {/* Private Notes */}
        <div className="bg-slate-900/50 border border-slate-800 rounded-lg p-4">
          <label className="block text-slate-300 text-sm font-medium mb-2 flex items-center gap-2">
            <svg className="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Private Interviewer Notes (Candidate cannot see these)
          </label>
          <textarea
            data-testid="interviewer-private-notes-input"
            value={privateNotes}
            onChange={(e) => onPrivateNotesChange(e.target.value)}
            placeholder="Record observations, concerns, or follow-up questions for the debrief..."
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 resize-y font-mono text-sm"
            rows={4}
            spellCheck={false}
          />
        </div>
      </div>

      {/* Audit Trail Feed */}
      <div className="border-t border-slate-800 bg-slate-900/50">
        <div className="px-4 py-3 flex items-center justify-between border-b border-slate-800">
          <h3 className="text-slate-100 font-medium flex items-center gap-2">
            <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
            Candidate Action Journal
          </h3>
          <span className="text-slate-500 text-xs font-mono">{auditTrail.length} events</span>
        </div>
        <div
          data-testid="audit-trail-event-feed"
          className="h-64 overflow-y-auto p-4 space-y-2 max-h-64"
        >
          {auditTrail.length === 0 ? (
            <div className="text-center text-slate-500 py-8 text-sm">
              No candidate actions recorded yet.
            </div>
          ) : (
            auditTrail
              .slice()
              .reverse()
              .map((event, idx) => (
                <div
                  key={`${event.timestamp}-${event.type}-${idx}`}
                  className="flex gap-3 px-2 py-2 bg-slate-950/50 rounded border border-slate-800 hover:border-slate-700 transition-colors"
                >
                  <div className="flex-shrink-0 w-20 text-right text-slate-500 font-mono text-xs select-none">
                    {event.timestamp}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-medium ${
                        event.type === 'command' ? 'bg-blue-900/50 text-blue-300' :
                        event.type === 'mitigation' ? 'bg-emerald-900/50 text-emerald-300' :
                        event.type === 'tab_switch' ? 'bg-amber-900/50 text-amber-300' :
                        event.type === 'rca_edit' ? 'bg-purple-900/50 text-purple-300' :
                        'bg-slate-700 text-slate-300'
                      }`}>
                        {event.type.toUpperCase()}
                      </span>
                      {event.severity && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          event.severity === 'critical' ? 'bg-red-900/50 text-red-300' :
                          event.severity === 'warning' ? 'bg-amber-900/50 text-amber-300' :
                          'bg-slate-700 text-slate-300'
                        }`}>
                          {event.severity.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-200 text-sm mt-1 font-mono truncate">{event.detail}</p>
                    {event.metadata && Object.keys(event.metadata).length > 0 && (
                      <details className="mt-1">
                        <summary className="text-slate-500 text-xs cursor-pointer hover:text-slate-300">Metadata</summary>
                        <pre className="mt-1 text-[10px] text-slate-400 bg-slate-900 p-2 rounded overflow-auto max-h-20">
                          {JSON.stringify(event.metadata, null, 2)}
                        </pre>
                      </details>
                    )}
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
}