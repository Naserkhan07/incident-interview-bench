import React, { useState, useMemo, useCallback } from 'react';
import { RubricScores, RubricItemId, RubricLevel, AuditEvent } from '../types/incident';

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
} as const;

interface RubricItem {
  id: RubricItemId;
  title: string;
  description: string;
  icon: string;
  guidance: string[];
}

const RUBRIC_ITEMS: RubricItem[] = [
  {
    id: 'TELEMETRY' as RubricItemId,
    title: 'Telemetry & Observability',
    description: 'Reviews metrics, logs, and traces to establish situational awareness.',
    icon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    guidance: [
      'Check key metrics (latency, error rate, saturation) before diving into logs.',
      'Correlate telemetry signals across services to identify the blast radius.',
      'Use dashboards to establish a baseline and detect anomalies quickly.',
    ],
  },
  {
    id: 'HYPOTHESIS' as RubricItemId,
    title: 'Hypothesis Generation',
    description: 'Forms and prioritizes hypotheses based on evidence.',
    icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
    guidance: [
      'Generate multiple hypotheses based on observed symptoms.',
      'Prioritize hypotheses by likelihood and impact.',
      'Design tests to confirm or reject each hypothesis efficiently.',
    ],
  },
  {
    id: 'BLAST_RADIUS' as RubricItemId,
    title: 'Blast Radius Assessment',
    description: 'Understands the scope of impact and downstream dependencies.',
    icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
    guidance: [
      'Identify all services and users affected by the incident.',
      'Assess cascading failure risks and dependency chains.',
      'Communicate the scope of impact to stakeholders clearly.',
    ],
  },
  {
    id: 'RCA' as RubricItemId,
    title: 'Root Cause Analysis',
    description: 'Identifies the underlying root cause, not just symptoms.',
    icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
    guidance: [
      'Use the 5 Whys or similar technique to drill past symptoms.',
      'Identify the root cause, not just the immediate trigger.',
      'Propose systemic fixes to prevent recurrence.',
    ],
  },
];

const WEIGHT_PERCENTAGES = {
  'rubric-score-telemetry': 25,
  'rubric-score-hypothesis': 25,
  'rubric-score-blast-radius': 30,
  'rubric-score-rca': 20,
} as const satisfies Record<RubricItemId, number>;

export default function InterviewerRubric({
  scores,
  onScoreChange,
  privateNotes,
  onPrivateNotesChange,
  auditTrail,
  isInterviewerView,
}: InterviewerRubricProps) {
  const [expandedItems, setExpandedItems] = useState<Set<RubricItemId>>(
    new Set(RUBRIC_ITEMS.map((i) => i.id))
  );

  const toggleExpanded = useCallback((id: RubricItemId) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const scoreMap = scores as unknown as Record<RubricItemId, number>;

  const totalScore = useMemo(() => {
    let weightedSum = 0;
    let totalWeight = 0;
    (Object.keys(WEIGHT_PERCENTAGES) as RubricItemId[]).forEach((id) => {
      const weight = (WEIGHT_PERCENTAGES as Record<string, number>)[id] ?? 25;
      const level = scoreMap[id] ?? 1;
      weightedSum += level * weight;
      totalWeight += weight;
    });
    return totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) / 100 : 0;
  }, [scores]);

  const overallRating = useMemo(() => {
    if (totalScore >= 2.5)
      return { label: 'Staff+', color: 'text-emerald-400', bg: 'bg-emerald-900/30' };
    if (totalScore >= 1.8) return { label: 'Senior', color: 'text-amber-400', bg: 'bg-amber-900/30' };
    return { label: 'Unsatisfactory', color: 'text-red-400', bg: 'bg-red-900/30' };
  }, [totalScore]);

  if (!isInterviewerView) {
    return (
      <div
        data-testid="interviewer-rubric-container"
        className="h-full flex flex-col items-center justify-center text-slate-500 p-8"
      >
        <svg className="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
          />
        </svg>
        <p className="text-lg font-medium">Interviewer View Required</p>
        <p className="text-sm mt-1">
          Switch to Interviewer mode in the top bar to access the evaluation rubric.
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="interviewer-rubric-container"
      className="h-full flex flex-col overflow-hidden bg-slate-950"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 bg-slate-900/50">
        <h2 className="text-slate-100 font-semibold text-lg flex items-center gap-2">
          <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          Interviewer Evaluation Rubric
        </h2>
        <div className={overallRating.bg + ' px-3 py-1 rounded-full'}>
          <span className={overallRating.color + ' font-mono font-bold text-sm'}>
            Overall: {overallRating.label} ({totalScore.toFixed(2)}/3.00)
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {RUBRIC_ITEMS.map((item) => {
          const currentScore = scoreMap[item.id];
          const weight = (WEIGHT_PERCENTAGES as Record<string, number>)[item.id] ?? 25;
          const isExpanded = expandedItems.has(item.id);
          const levelInfo =
            currentScore !== undefined
              ? LEVEL_LABELS[currentScore as RubricLevel]
              : LEVEL_LABELS[1];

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
                    L{currentScore ?? 1} - {levelInfo.label}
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
                    {[1, 2, 3].map((level) => (
                      <button
                        key={level}
                        onClick={() => onScoreChange(item.id, level as RubricLevel)}
                        className={`px-3 py-2 rounded text-sm font-medium transition-colors ${
                          currentScore === level
                            ? levelInfo.color.replace('bg-', 'text-') + ' bg-slate-700'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        L{level}
                      </button>
                    ))}
                  </div>
                  <div className="mt-4">
                    <h4 className="text-slate-300 text-xs font-semibold uppercase tracking-wider mb-2">
                      Guidance
                    </h4>
                    <ul className="text-slate-400 text-sm space-y-1 list-disc list-inside">
                      {item.guidance.map((g, i) => (
                        <li key={i}>{g}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}