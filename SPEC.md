# SPEC.md — IncidentBench: Systems Debugging Interview Sandbox

**Version:** 1.0.0  
**Target Platform:** Single-Page Application (Vite + React 18+ + TypeScript + Tailwind CSS)  
**State Architecture:** Zero-backend, pure client-side deterministic state engine with sub-second virtual incident clock.

---

## 1. Product Overview & Core Personas

### 1.1 Product Overview
**IncidentBench** is an interactive production incident flight simulator for conducting live, high-signal systems debugging interviews for Senior, Staff, and Principal Infrastructure and Backend Engineers. It replaces artificial algorithmic puzzles and hand-wavy whiteboard diagrams with a realistic, deterministic production outage. Candidates triage telemetry charts, execute diagnostic shell commands in an in-browser terminal, inspect synchronized logs, and dispatch mitigation runbooks under simulated operational blast radius conditions.

### 1.2 User Personas
1. **Candidate (Senior/Staff Infrastructure/Backend Engineer):**
   - Goal: Triage an ongoing Sev-1 outage, isolate root causes using telemetry and CLI diagnostics, execute safe mitigations without escalating the blast radius, and document a structured Root Cause Analysis (RCA).
   - Key Needs: Responsive terminal, realistic mock outputs (`kubectl`, `psql`, `curl`, `grep`, `top`), correlated metrics, and instant feedback on applied interventions.
2. **Interviewer / SRE Hiring Lead (Observer / Grader):**
   - Goal: Objectively measure candidate operational instincts, hypothesis formulation speed, telemetry literacy, blast-radius awareness, and post-incident documentation against standardized Staff-level rubrics.
   - Key Needs: Hidden ground-truth toggle, timeline scrubber, automated action log with timestamps, objective rubric scoring checklist, and one-click session scorecard export.

---

## 2. Architecture & Deterministic Simulation Engine

### 2.1 State Engine Design
The entire simulation is driven by an in-memory client-side state machine governed by a tick engine:
- **Virtual Incident Clock ($T$):** Starts at $T+00:00$ (outage active). Runs at configurable rates: `Paused`, `1x` (1 real sec = 1 sim sec), `2x`, `5x`.
- **Telemetry Vector Generator:** Deterministic mathematical curves for Latency (P50/P99), Error Rate (5xx %), Saturation (CPU/Memory/IOPs), and Traffic (QPS/RPS) parameterized by:
  $$\text{Metric}(t) = \text{BaseLine} + \text{ScenarioCurve}(t) + \sum \text{MitigationDeltas}(t - t_{\text{applied}}) + \text{Jitter}(\text{seed})$$
- **Log Ring Buffer:** High-volume, time-indexed stream of JSON logs with severity (`INFO`, `WARN`, `ERROR`, `FATAL`) emitted in lockstep with $T$.
- **Audit Action Journal:** Immutable log capturing every command entered, tab switched, chart zoomed, mitigation triggered, and RCA note typed.

---

## 3. End-to-End User Workflow & Preloaded Scenarios

### 3.1 First-Time Visitor Immediate Value (Out-of-the-Box)
On first load, IncidentBench immediately boots into **Scenario 1 ("Black Friday Checkout: Database Connection Pool Exhaustion")** in active degraded state ($T+03:20$ into the outage).
- The metric dashboard flashes red: Checkout Service P99 latency is **8,450ms** (SLA: 150ms), HTTP 503 rate is **38.2%**, and the database connection pool is pegged at **200/200**.
- The candidate can immediately open the terminal, run `kubectl get pods`, grep the logs for `PG::ConnectionBad`, apply a canary rollback, and watch metrics recover in real time.

### 3.2 Preloaded Scenarios Catalog

| Scenario ID | Name | Failure Signature | Ground Truth Root Cause | Safe Resolution | Destructive Trap (Blast Radius) |
|---|---|---|---|---|---|
| `scenario-db-pool-exhaustion` *(Default)* | **Black Friday Checkout:** Connection Pool Exhaustion | P99 latency spikes to 12s; 503 errors; DB CPU low (15%), connection count at max (200/200). | Deployment `v2.4.1` of `analytics-sync` microservice introduced unclosed read-only DB handles in a goroutine leak. | Rollback `analytics-sync` to `v2.4.0` OR drop idle connections via `psql` + throttle `analytics-sync`. | Scaling up checkout pods exhausts remaining TCP ports, crashing PostgreSQL instance completely. |
| `scenario-kafka-rebalance` | **Payment Pipeline:** Cascading Kafka Rebalance Storm | Consumer lag surges to 450,000; payment webhook timeouts; zero throughput. | Long GC pause on node `pay-worker-03` exceeded `max.poll.interval.ms` (300s), triggering infinite group rebalance loop. | Increase `max.poll.interval.ms` or isolate dead worker `pay-worker-03` from consumer group. | Restarting all consumer pods simultaneously creates an endless cluster-wide thundering rebalance storm. |
| `scenario-cache-stampede` | **Product Catalog:** Redis Cache Stampede | P99 latency 4,200ms; Redis CPU 100%; DB IOPS throttled at AWS volume limits. | Marketing flash-sale triggered TTL expiration on the hot `category:electronics` key without mutex locking. | Enable stale-while-revalidate circuit breaker in API gateway + warm the specific hot key via Redis CLI. | Flushing Redis cache instantly crashes downstream PostgreSQL primary replicas. |

---

## 4. UI Layout, Interactive Controls, and `data-testid` Registry

The interface uses a dense, dark-mode terminal/observability dashboard layout (Grafana + Datadog + AWS CloudWatch aesthetic).

```
+----------------------------------------------------------------------------------------------------+
| TOPBAR: Scenario Selector | Clock / Playback Controls | Triage Score | Role Toggle | Export / Reset|
+--------------------------------------------------+-------------------------------------------------+
| LEFT (45%): Telemetry Dashboard                  | RIGHT (55%): Systems Diagnostic Workspace       |
| - Service Topology Map                           | - Tab 1: Interactive Diagnostic Shell (Terminal)|
| - Real-Time Time-Series Charts (Latency, Errors, | - Tab 2: Live Log Stream & Grep Filter          |
|   Pool Saturation, Host Resources)               | - Tab 3: Mitigation Runbook Dispatcher          |
| - Active Alerts & PagerDuty Banner               | - Tab 4: Post-Mortem & RCA Scratchpad           |
|                                                  | - Tab 5: Interviewer Evaluation & Rubric Guide  |
+--------------------------------------------------+-------------------------------------------------+
```

### 4.1 Top Navigation & Simulation Header

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Scenario Selector Dropdown | Select active incident scenario | `scenario-selector-dropdown` |
| Virtual Clock Display | Shows current incident timestamp ($T+MM:SS$) | `incident-clock-display` |
| Play/Pause Toggle | Pauses or resumes virtual time progression | `playback-play-pause-btn` |
| Playback Speed Toggle | Cycles through 1x, 2x, 5x simulation speed | `playback-speed-toggle-btn` |
| Role View Mode Switch | Toggles between `Candidate View` and `Interviewer View` | `role-mode-toggle-switch` |
| Reveal Ground Truth Button | *(Interviewer only)* Shows solution & hidden failure graph | `reveal-ground-truth-btn` |
| Reset Scenario Button | Restores initial incident state ($T+00:00$) with confirmation | `reset-scenario-btn` |
| Export Scorecard Button | Exports interview scorecard & action timeline (JSON/Markdown) | `export-scorecard-btn` |

### 4.2 Left Panel: Telemetry & Infrastructure Health

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Service Topology Graph | Interactive node graph showing service connections & health | `service-topology-container` |
| Topology Node Item | Individual service box (e.g., `api-gateway`, `checkout-svc`, `pg-primary`) | `topology-node-{serviceId}` |
| Latency Chart Container | Time-series chart for P50, P95, P99 response times | `telemetry-chart-latency` |
| Error Rate Chart Container | Time-series chart for HTTP 4xx, 5xx, and drop percentages | `telemetry-chart-errors` |
| Resource Saturation Chart | Metric chart for CPU, Memory, DB Connection Pool Saturation | `telemetry-chart-saturation` |
| Telemetry Time Range Selector | Zooms time horizon (`Last 5m`, `Last 15m`, `Last 1h`, `Incident Inception`) | `telemetry-timeframe-selector` |
| Live Pager Alert Banner | Displays triggering alert (e.g., `CRITICAL: CheckoutServiceP99High`) | `active-incident-alert-banner` |

### 4.3 Right Panel: Workspace Tabs & Core Tools

#### Tab Navigation

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Terminal Tab Button | Switches to interactive command shell | `tab-btn-terminal` |
| Logs Stream Tab Button | Switches to structured log stream and search filter | `tab-btn-logs` |
| Mitigations Tab Button | Switches to runbook dispatch and remediation controls | `tab-btn-mitigations` |
| RCA Scratchpad Tab Button | Switches to candidate incident investigation and post-mortem notes | `tab-btn-rca` |
| Evaluation Rubric Tab Button | Switches to interviewer grading rubric and assessment trail | `tab-btn-rubric` |

---

#### View 1: Interactive Diagnostic Shell (Terminal Tab)

A fully functional, simulated Linux terminal with command history (Arrow Up/Down), command completion, and realistic ANSI color outputs.

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Terminal Output Window | Displays stdout/stderr history with colorized output | `terminal-output-window` |
| Terminal Command Input | Raw command input prompt (`sre@incident-bench:~$`) | `terminal-command-input` |
| Terminal Clear Button | Clears current terminal output | `terminal-clear-btn` |
| Quick-Command Snippet: Pods | Injects `kubectl get pods -n prod` into terminal | `quick-cmd-kubectl-pods` |
| Quick-Command Snippet: Top | Injects `kubectl top pods -n prod` into terminal | `quick-cmd-kubectl-top` |
| Quick-Command Snippet: PSQL | Injects `psql -c "SELECT ... pg_stat_activity"` | `quick-cmd-psql-stat` |
| Quick-Command Snippet: Curl | Injects `curl -Iv https://checkout.internal/healthz` | `quick-cmd-curl-health` |

---

#### View 2: Live Log Stream & Grep Filter (Logs Tab)

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Log Search Input | Regex/text filter input for filtering log messages | `log-search-input` |
| Log Service Filter Dropdown | Filters logs by specific pod/service | `log-service-filter-dropdown` |
| Log Level Filter Selector | Multi-select for `INFO`, `WARN`, `ERROR`, `FATAL` | `log-level-filter-selector` |
| Log Auto-Scroll Toggle | Freezes or follows incoming real-time log entries | `log-autoscroll-toggle-btn` |
| Log Stream View Container | Scrollable list of structured log entries | `log-stream-container` |
| Individual Log Row | Single structured log line with timestamp, pod, and trace ID | `log-entry-row-{index}` |

---

#### View 3: Mitigation Runbook Dispatcher (Mitigations Tab)

Displays available interventions. Interventions have distinct **Execution Latency** (simulated deployment time), **Success Curves**, and **Blast Radius Risk**.

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Mitigation Panel Container | Lists all executable operational interventions | `mitigation-dispatcher-container` |
| Action: Rollback Analytics Worker | Rollback `analytics-sync` from `v2.4.1` to `v2.4.0` | `mitigation-action-rollback-analytics` |
| Action: Scale Up Checkout Svc | Scales `checkout-svc` deployment from 10 to 30 replicas | `mitigation-action-scaleup-checkout` |
| Action: Restart Primary Database | Hard restart of primary PostgreSQL node | `mitigation-action-restart-db` |
| Action: Terminate Idle Connections | Executes `pg_terminate_backend()` for idle handles > 30s | `mitigation-action-kill-idle-conns` |
| Action: Enable Shedding / Rate-Limit | Drops 30% of non-essential traffic at ingress | `mitigation-action-enable-rate-limiting` |
| Mitigation Execution Modal | Prompts for confirmation and parameters before applying | `mitigation-confirm-modal` |
| Mitigation Confirm Button | Confirms and triggers selected intervention | `mitigation-modal-confirm-btn` |
| Mitigation Cancel Button | Aborts intervention execution dialog | `mitigation-modal-cancel-btn` |
| Mitigation History Timeline | Shows status (`In Progress`, `Success`, `Failed`, `Worsened`) | `mitigation-history-timeline` |

---

#### View 4: Post-Mortem & RCA Scratchpad (RCA Tab)

Allows candidates to record real-time operational hypotheses, verified evidence, and root-cause summaries.

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Incident Title Input | Candidate-authored title for the incident | `rca-incident-title-input` |
| Hypothesis Formulation Input | Text area for initial hypotheses tested | `rca-hypothesis-textarea` |
| Root Cause Summary Input | Candidate's detailed explanation of the defect | `rca-root-cause-textarea` |
| Blast Radius & Impact Notes | Candidate notes on affected customers and services | `rca-impact-textarea` |
| Action Items / Prevention Input | Short/Long term preventive measures checklist | `rca-action-items-textarea` |
| Save RCA Draft Button | Persists candidate notes to audit journal | `rca-save-draft-btn` |

---

#### View 5: Interviewer Evaluation & Rubric Guide (Interviewer View)

| UI Element | Functionality | `data-testid` |
|---|---|---|
| Rubric Scorecard Container | Scoring matrix assessing Senior vs. Staff competencies | `interviewer-rubric-container` |
| Rubric Item: Telemetry Literacy | Grade button group (1=Unsatisfactory, 2=Senior, 3=Staff+) | `rubric-score-telemetry` |
| Rubric Item: Hypothesis Rigor | Grade button group (1=Unsatisfactory, 2=Senior, 3=Staff+) | `rubric-score-hypothesis` |
| Rubric Item: Blast Radius Control | Grade button group (1=Unsatisfactory, 2=Senior, 3=Staff+) | `rubric-score-blast-radius` |
| Rubric Item: RCA & Remediation | Grade button group (1=Unsatisfactory, 2=Senior, 3=Staff+) | `rubric-score-rca` |
| Interviewer Private Notes | Private notes area visible only to interviewers | `interviewer-private-notes-input` |
| Candidate Action Journal Feed | Chronological audit trail with micro-timestamps of all candidate moves | `audit-trail-event-feed` |

---

## 5. In-Browser Diagnostic Terminal Specification

The terminal supports realistic subset implementations of standard SRE diagnostic tools. Any unrecognized command returns standard POSIX exit status `127: command not found`.

### 5.1 Command Specification Matrix

```
Supported Binary Commands:
- kubectl [get, describe, logs, top]
- psql [-c query]
- curl [-I, -v, --head, endpoint]
- grep [-i, -E, pattern]
- top / htop
- history
- help
```

#### Detailed Command Examples & Outputs (Scenario 1: DB Pool Exhaustion)

1. `kubectl get pods -n prod`
   ```text
   NAME                                READY   STATUS    RESTARTS   AGE
   checkout-svc-78f94d4d5-a1b2c        1/1     Running   2          4h
   checkout-svc-78f94d4d5-x9y8z        1/1     Running   3          4h
   analytics-sync-64d858564-9w21q      1/1     Running   0          18m
   payment-gateway-5c8f877d4-k4m2n     1/1     Running   0          12d
   postgres-primary-0                  1/1     Running   0          45d
   redis-catalog-master-0              1/1     Running   0          18d
   ```
2. `kubectl top pods -n prod`
   ```text
   NAME                                CPU(cores)   MEMORY(bytes)
   checkout-svc-78f94d4d5-a1b2c        420m         312Mi
   checkout-svc-78f94d4d5-x9y8z        485m         328Mi
   analytics-sync-64d858564-9w21q      45m          180Mi
   postgres-primary-0                  180m         3840Mi
   ```
3. `kubectl logs analytics-sync-64d858564-9w21q --tail=4`
   ```text
   2025-01-20T14:02:11Z [INFO] worker started for sync batch #4812
   2025-01-20T14:02:12Z [DEBUG] acquired db handle from shared pool (pool_idle: 0, active: 198)
   2025-01-20T14:02:12Z [WARN] context deadline exceeded while waiting for query ack; leaking goroutine
   2025-01-20T14:02:13Z [DEBUG] acquired db handle from shared pool (pool_idle: 0, active: 199)
   ```
4. `psql -c "SELECT count(*), state FROM pg_stat_activity GROUP BY state;"`
   ```text
    count | state  
   -------+--------
      194 | idle in transaction
        6 | active
   (2 rows)
   ```
5. `curl -Iv http://checkout-svc.prod.svc.cluster.local/healthz`
   ```text
   * Connecting to checkout-svc.prod.svc.cluster.local (10.96.14.21:80)
   < HTTP/1.1 503 Service Unavailable
   < X-Service-Latency: 12104ms
   < Content-Type: application/json
   {"error":"timeout waiting for database connection pool slot after 10000ms"}
   ```

---

## 6. Staff+ Competency Scoring & Assessment Engine

IncidentBench objectively calculates candidate seniority across four dimensions based on interaction telemetry:

```
                      CANDIDATE INTERACTION AUDIT TRAIL
                                      │
       ┌────────────────┬─────────────┴────────────────┬────────────────┐
       ▼                ▼                              ▼                ▼
[Telemetry Read]  [Diagnostic Paths]             [Mitigations]     [Post-Mortem]
- Checked P99?    - Hypothesized before acting?  - Blast radius?   - Accurate RC?
- Found DB Pool?  - Identified goroutine leak?   - Rollback vs DB  - Preventative
                                                   restart crash?    action items?
       │                │                              │                │
       └────────────────┼──────────────────────────────┴────────────────┘
                        ▼
       EVALUATION RUBRIC MATRIX & FINAL SENIORITY RATING
       (Senior vs. Staff vs. Principal SRE Profile)
```

### 6.1 Objective Scoring Rules

1. **Telemetry Literacy (Weight: 25%):**
   - *Staff Criteria:* Analyzes connection metrics and latencies before touching configurations. Correlates recent deployment timestamp ($T - 18\text{m}$) with outage onset ($T - 15\text{m}$).
   - *Penalty (-15 pts):* Dispatches destructive restart without checking connection state or process list.
2. **Diagnostic Rigor (Weight: 25%):**
   - *Staff Criteria:* Uses specific non-destructive probes (`pg_stat_activity`, targeted pod logs) within 4 minutes of triage start.
   - *Senior Criteria:* Relies only on generic `kubectl logs` and trial-and-error.
3. **Mitigation Trade-Off & Blast Radius Awareness (Weight: 30%):**
   - *Staff Criteria:* Selects minimal blast-radius action (e.g., rolling back defective worker deployment or dropping stale analytics connections).
   - *Catastrophic Failure Trap (-40 pts):* Triggers "Restart Primary Database" or "Scale Checkout Pods to 30x" during connection saturation, dropping ongoing transactions or knocking PostgreSQL offline completely.
4. **Time to Containment (MTTC) & Stability (Weight: 20%):**
   - $MTTC < 6\text{ minutes}$: Staff / Principal tier.
   - $MTTC$ between $6 - 12\text{ minutes}$: Senior tier.
   - $MTTC > 15\text{ minutes}$ or unmitigated: Unsatisfactory.

---

## 7. Edge Cases, Validation Rules, and Constraints

### 7.1 Simulation Edge Cases
1. **Clock Paused During Intervention:**
   - If user triggers an intervention while clock is paused, prompt banner: *"Simulation paused: Advance clock to execute deployment rollout."*
2. **Terminal Injection / Invalid Flags:**
   - Malformed arguments (e.g., `kubectl --invalid-arg`) must return accurate POSIX exit code errors rather than crashing the virtual terminal.
3. **Multiple Conflicting Mitigations:**
   - If a candidate triggers "Scale Up Checkout Pods" and "Rollback Analytics Sync" concurrently, the simulation engine calculates the composite delta: the rollback stops the connection leak, while the replica scale-up temporarily spikes memory before stabilizing.
4. **Log Search Regex Safety:**
   - Input to `log-search-input` is sanitized against catastrophic backtracking (ReDoS); if invalid regex is supplied, fall back to literal string search without throwing uncaught exceptions.

### 7.2 Explicit Non-Goals
1. **No Live Cloud Infrastructure:** IncidentBench does not spin up Docker containers, Kubernetes nodes, or AWS EC2 instances. All systems are modeled via deterministic virtual state machines.
2. **No Arbitrary Bash Execution:** The terminal does not run arbitrary Node/Python code or external curl network calls; it supports the bounded set of documented diagnostic binaries.
3. **No Multi-Tenant Live WebSockets:** Designed as an in-browser interview sandbox; synchronization between Candidate and Interviewer happens over local session export/import (JSON) or screen-share without requiring backend account infrastructure.

---

## 8. Implementation File Structure (Vite + React + TS)

```
src/
├── components/
│   ├── topbar/
│   │   ├── TopBar.tsx                      // Controls, Clock, Scenarios, Role Switch
│   │   └── PlaybackControls.tsx
│   ├── telemetry/
│   │   ├── MetricChart.tsx                 // Canvas / SVG Recharts time-series
│   │   ├── TelemetryDashboard.tsx         // Latency, Errors, Saturation charts
│   │   └── ServiceTopology.tsx             // Interactive node health graph
│   ├── workspace/
│   │   ├── TerminalView.tsx                // Virtual shell with history & command parser
│   │   ├── LogStreamView.tsx               // Log filtering, search & autoscroll
│   │   ├── MitigationDispatcher.tsx        // Runbook action cards, status & modal
│   │   ├── PostMortemScratchpad.tsx        // Structured RCA markdown/text inputs
│   │   └── InterviewerRubric.tsx           // Staff+ grading scorecard & audit trail
│   └── common/
│       └── Badge.tsx
├── engine/
│   ├── simulationEngine.ts                 // Master tick loop and state transitions
│   ├── commandParser.ts                    // Virtual CLI handler (kubectl, psql, curl)
│   ├── scenarioCatalog.ts                  // Definitions for DB pool, Kafka, Cache stampede
│   └── telemetryCurves.ts                  // Mathematical delta functions per mitigation
├── types/
│   ├── incident.ts                         // Scenario, Service, Metric, and Log types
│   ├── terminal.ts                         // CLI execution types and output formatters
│   └── rubric.ts                           // Scoring dimensions and audit events
├── App.tsx
└── main.tsx
```

---

## 9. Verification & Acceptance Criteria

1. **Preloaded State:** On app load, `scenario-db-pool-exhaustion` starts running automatically; `telemetry-chart-latency` renders showing elevated P99 response times above 8,000ms.
2. **Terminal Functionality:** Typing `kubectl get pods -n prod` in `terminal-command-input` and pressing `Enter` displays all pods with statuses and ages in `terminal-output-window`.
3. **Deterministic Resolution:**
   - Clicking `mitigation-action-rollback-analytics` and confirming decreases P99 latency below 150ms and error rate below 0.1% within 30 virtual seconds.
   - Clicking `mitigation-action-scaleup-checkout` increases DB connection demand, worsening latency to >15,000ms and logging PostgreSQL connection crash alerts.
4. **Audit Logging:** Every command entered in the terminal and mitigation clicked immediately registers in `audit-trail-event-feed` with exact simulation timestamp ($T+MM:SS$).
5. **Scorecard Export:** Clicking `export-scorecard-btn` triggers a download of a clean Markdown report containing the candidate's RCA, rubric scores, MTTC, and full timestamped command timeline.