import React, { useMemo, useEffect, useState } from 'react';
import { useSimulation } from '../hooks/useSimulation';
import { getCurrentMetrics, getServiceMetricsAtTime, buildTelemetrySeries } from '../engine/telemetryCurves';
import { TOPOLOGY_SERVICES } from '../data/mockData';
import type { ServiceDefinition, MetricPoint, TelemetrySeries, TimeRange, ServiceHealth } from '../types/incident';

const TIME_RANGES: { value: TimeRange; label: string }[] = [
  { value: '5m', label: 'Last 5m' },
  { value: '15m', label: 'Last 15m' },
  { value: '1h', label: 'Last 1h' },
  { value: 'inception', label: 'Incident Inception' },
];

const CHART_HEIGHT = 160;
const CHART_PADDING = { top: 20, right: 40, bottom: 40, left: 60 };

function AlertBanner({ message, severity }: { message: string; severity: 'critical' | 'warning' | 'info' }) {
  const colors = {
    critical: 'bg-red-900/50 border-red-500 text-red-200',
    warning: 'bg-amber-900/50 border-amber-500 text-amber-200',
    info: 'bg-blue-900/50 border-blue-500 text-blue-200',
  };
  const icons = {
    critical: '🔴',
    warning: '🟡',
    info: '🔵',
  };

  return (
    <div
      data-testid="active-incident-alert-banner"
      className={`${colors[severity]} border-l-4 px-4 py-3 rounded-r-lg flex items-center gap-3 animate-pulse`}
      role="alert"
      aria-live="assertive"
    >
      <span className="text-xl">{icons[severity]}</span>
      <span className="font-mono text-sm font-medium">{message}</span>
    </div>
  );
}

function TimeframeSelector({ value, onChange }: { value: TimeRange; onChange: (v: TimeRange) => void }) {
  return (
    <select
      data-testid="telemetry-timeframe-selector"
      value={value}
      onChange={(e) => onChange(e.target.value as TimeRange)}
      className="bg-gray-800 border border-gray-600 rounded px-3 py-1.5 text-sm text-gray-100 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-transparent"
      aria-label="Telemetry time range"
    >
      {TIME_RANGES.map((r) => (
        <option key={r.value} value={r.value}>
          {r.label}
        </option>
      ))}
    </select>
  );
}

function ServiceTopology({ services, currentMetrics, virtualTime }: { 
  services: ServiceDefinition[]; 
  currentMetrics: Map<string, MetricPoint>;
  virtualTime: number;
}) {
  const getHealth = (serviceId: string): ServiceHealth => {
    const metrics = currentMetrics.get(serviceId);
    if (!metrics) return 'healthy';
    if (metrics.errorRate > 0.1 || metrics.latencyP99 > 5000) return 'critical';
    if (metrics.errorRate > 0.02 || metrics.latencyP99 > 1000) return 'degraded';
    return 'healthy';
  };

  const healthColors = {
    healthy: 'bg-green-500 border-green-500',
    degraded: 'bg-amber-500 border-amber-500',
    critical: 'bg-red-500 border-red-500',
    unknown: 'bg-gray-500 border-gray-500',
  };

  const healthLabels = {
    healthy: 'Healthy',
    degraded: 'Degraded',
    critical: 'Critical',
    unknown: 'Unknown',
  };

  return (
    <div data-testid="service-topology-container" className="space-y-3" role="list" aria-label="Service topology">
      {services.map((svc) => {
        const health = getHealth(svc.id);
        const metrics = currentMetrics.get(svc.id);
        const isDatabase = svc.type === 'database';
        const isCache = svc.type === 'cache';
        
        return (
          <div
            key={svc.id}
            data-testid={`topology-node-${svc.id}`}
            className={`group relative flex items-center gap-3 p-3 rounded-lg border transition-all duration-200 ${
              health === 'critical' ? 'border-red-500/50 bg-red-900/20' :
              health === 'degraded' ? 'border-amber-500/50 bg-amber-900/20' :
              'border-gray-700 bg-gray-800/50'
            }`}
            role="listitem"
            aria-label={`${svc.name}: ${healthLabels[health]}`}
          >
            <div className="flex items-center gap-3 min-w-[180px]">
              <div
                className={`w-3 h-3 rounded-full border-2 ${healthColors[health]} animate-pulse`}
                aria-hidden="true"
              />
              <div>
                <div className="font-mono text-sm font-medium text-gray-100">{svc.name}</div>
                <div className="font-mono text-xs text-gray-500">{svc.id}</div>
              </div>
            </div>
            
            <div className="flex-1 flex items-center justify-end gap-4 text-right min-w-0">
              {metrics && (
                <>
                  <div className="hidden sm:block">
                    <div className="font-mono text-xs text-gray-400">P99</div>
                    <div className={`font-mono text-sm font-medium ${metrics.latencyP99 > 1000 ? 'text-red-400' : metrics.latencyP99 > 500 ? 'text-amber-400' : 'text-green-400'}`}>
                      {metrics.latencyP99.toFixed(0)}ms
                    </div>
                  </div>
                  <div className="hidden md:block">
                    <div className="font-mono text-xs text-gray-400">Err%</div>
                    <div className={`font-mono text-sm font-medium ${metrics.errorRate > 0.05 ? 'text-red-400' : metrics.errorRate > 0.01 ? 'text-amber-400' : 'text-green-400'}`}>
                      {(metrics.errorRate * 100).toFixed(1)}%
                    </div>
                  </div>
                  {(isDatabase || isCache) && (
                    <div className="hidden lg:block">
                      <div className="font-mono text-xs text-gray-400">Pool</div>
                      <div className={`font-mono text-sm font-medium ${metrics.connectionPoolUsed && metrics.connectionPoolUsed / (metrics.connectionPoolTotal || 1) > 0.9 ? 'text-red-400' : 'text-green-400'}`}>
                        {metrics.connectionPoolUsed ?? 0}/{metrics.connectionPoolTotal ?? 0}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MetricChart({
  series,
  title,
  yLabel,
  color,
  dataTestId,
  timeRange,
  virtualTime,
  threshold,
}: {
  series: TelemetrySeries;
  title: string;
  yLabel: string;
  color: string;
  dataTestId: string;
  timeRange: TimeRange;
  virtualTime: number;
  threshold?: number;
}) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const { points, minY, maxY } = useMemo(() => {
    let data = series.points;
    if (timeRange !== 'inception') {
      const cutoff = virtualTime - (timeRange === '5m' ? 300 : timeRange === '15m' ? 900 : 3600);
      data = data.filter((p) => p.timestamp >= cutoff);
    }
    if (data.length === 0) data = [{ timestamp: virtualTime, value: 0 }];
    
    const values = data.map((p) => p.value);
    const minVal = Math.min(...values, threshold ?? Infinity);
    const maxVal = Math.max(...values, threshold ?? -Infinity);
    const padding = (maxVal - minVal) * 0.1 || 1;
    
    return {
      points: data,
      minY: minVal - padding,
      maxY: maxVal + padding,
    };
  }, [series, timeRange, virtualTime, threshold]);

  const width = containerRef.current?.clientWidth ?? 400;
  const innerWidth = width - CHART_PADDING.left - CHART_PADDING.right;
  const innerHeight = CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom;

  const xScale = (t: number) => {
    const minT = points[0]?.timestamp ?? virtualTime - 300;
    const maxT = points[points.length - 1]?.timestamp ?? virtualTime;
    const range = maxT - minT || 1;
    return CHART_PADDING.left + ((t - minT) / range) * innerWidth;
  };

  const yScale = (v: number) => {
    const range = maxY - minY || 1;
    return CHART_PADDING.top + innerHeight - ((v - minY) / range) * innerHeight;
  };

  const pathData = useMemo(() => {
    if (points.length < 2) return '';
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.timestamp)} ${yScale(p.value)}`)
      .join(' ');
  }, [points, xScale, yScale]);

  const thresholdPath = threshold !== undefined ? useMemo(() => {
    const y = yScale(threshold);
    return `M ${CHART_PADDING.left} ${y} L ${width - CHART_PADDING.right} ${y}`;
  }, [threshold, width, yScale]) : null;

  const yTicks = useMemo(() => {
    const count = 4;
    return Array.from({ length: count + 1 }, (_, i) => minY + (maxY - minY) * (i / count));
  }, [minY, maxY]);

  const xTicks = useMemo(() => {
    const count = 4;
    const minT = points[0]?.timestamp ?? virtualTime - 300;
    const maxT = points[points.length - 1]?.timestamp ?? virtualTime;
    return Array.from({ length: count + 1 }, (_, i) => minT + (maxT - minT) * (i / count));
  }, [points, virtualTime]);

  const formatValue = (v: number) => {
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    if (v >= 1) return v.toFixed(0);
    return v.toFixed(2);
  };

  const formatTime = (t: number) => {
    const mins = Math.floor(t / 60);
    const secs = t % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="bg-gray-900/50 border border-gray-700 rounded-lg p-4" data-testid={dataTestId}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-mono text-sm font-medium text-gray-200">{title}</h3>
        <span className="font-mono text-xs text-gray-500">{yLabel}</span>
      </div>
      <div ref={containerRef} className="relative">
        <svg ref={svgRef} width="100%" height={CHART_HEIGHT} className="w-full" aria-hidden="true">
          <defs>
            <linearGradient id={`gradient-${dataTestId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.3" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          
          {/* Grid lines */}
          <g stroke="currentColor" strokeWidth="0.5" opacity="0.1">
            {yTicks.map((v, i) => (
              <line key={i} x1={CHART_PADDING.left} y1={yScale(v)} x2={width - CHART_PADDING.right} y2={yScale(v)} />
            ))}
            {xTicks.map((t, i) => (
              <line key={i} x1={xScale(t)} y1={CHART_PADDING.top} x2={xScale(t)} y2={CHART_PADDING.top + innerHeight} />
            ))}
          </g>

          {/* Threshold line */}
          {thresholdPath && (
            <path
              d={thresholdPath}
              stroke="currentColor"
              strokeWidth="1"
              strokeDasharray="4,4"
              opacity="0.5"
              stroke={color}
            />
          )}

          {/* Area fill */}
          {points.length > 1 && (
            <path
              d={`${pathData} L ${xScale(points[points.length - 1].timestamp)} ${CHART_PADDING.top + innerHeight} L ${CHART_PADDING.left} ${CHART_PADDING.top + innerHeight} Z`}
              fill={`url(#gradient-${dataTestId})`}
            />
          )}

          {/* Line */}
          {pathData && (
            <path
              d={pathData}
              stroke={color}
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Current value indicator */}
          {points.length > 0 && (
            <g>
              <circle
                cx={xScale(points[points.length - 1].timestamp)}
                cy={yScale(points[points.length - 1].value)}
                r={4}
                fill={color}
                stroke="#0d1117"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>

        {/* Y-axis labels */}
        <div className="absolute left-0 top-0 h-full flex flex-col justify-between px-1 pointer-events-none">
          {yTicks.slice().reverse().map((v, i) => (
            <div key={i} className="font-mono text-[10px] text-gray-500 -ml-12 w-12 text-right">
              {formatValue(v)}
            </div>
          ))}
        </div>

        {/* X-axis labels */}
        <div className="absolute bottom-0 left-0 right-0 flex justify-between px-1 pointer-events-none -mb-8">
          {xTicks.map((t, i) => (
            <div key={i} className="font-mono text-[10px] text-gray-500 w-16 text-center">
              T+{formatTime(t)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function TelemetryDashboard() {
  const {
    state,
    virtualTime,
    timeRange,
    setTimeRange,
  } = useSimulation();

  const currentMetrics = useMemo(() => getCurrentMetrics(state.scenarioId, virtualTime), [state.scenarioId, virtualTime]);
  
  const latencySeries = useMemo(() => buildTelemetrySeries(state.scenarioId, 'latencyP99', virtualTime), [state.scenarioId, virtualTime]);
  const errorSeries = useMemo(() => buildTelemetrySeries(state.scenarioId, 'errorRate', virtualTime), [state.scenarioId, virtualTime]);
  const saturationSeries = useMemo(() => buildTelemetrySeries(state.scenarioId, 'cpu', virtualTime), [state.scenarioId, virtualTime]);

  const activeAlert = useMemo(() => {
    const checkoutMetrics = currentMetrics.get('checkout-svc');
    if (checkoutMetrics && (checkoutMetrics.latencyP99 > 5000 || checkoutMetrics.errorRate > 0.1)) {
      return {
        message: `CRITICAL: CheckoutService P99 ${checkoutMetrics.latencyP99.toFixed(0)}ms | Error Rate ${(checkoutMetrics.errorRate * 100).toFixed(1)}% | DB Pool Exhausted`,
        severity: 'critical' as const,
      };
    }
    const analyticsMetrics = currentMetrics.get('analytics-sync');
    if (analyticsMetrics && analyticsMetrics.latencyP99 > 2000) {
      return {
        message: `WARNING: AnalyticsSync latency elevated (${analyticsMetrics.latencyP99.toFixed(0)}ms P99)`,
        severity: 'warning' as const,
      };
    }
    return null;
  }, [currentMetrics]);

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gray-950" data-testid="telemetry-dashboard">
      {/* Alert Banner */}
      {activeAlert && (
        <div className="p-4 border-b border-gray-800">
          <AlertBanner message={activeAlert.message} severity={activeAlert.severity} />
        </div>
      )}

      {/* Service Topology */}
      <section className="p-4 border-b border-gray-800 overflow-y-auto flex-1 min-h-0" aria-labelledby="topology-heading">
        <div className="flex items-center justify-between mb-3">
          <h2 id="topology-heading" className="font-mono text-sm font-medium text-gray-200">Service Topology</h2>
          <TimeframeSelector value={timeRange} onChange={setTimeRange} />
        </div>
        <ServiceTopology 
          services={TOPOLOGY_SERVICES} 
          currentMetrics={currentMetrics}
          virtualTime={virtualTime}
        />
      </section>

      {/* Metric Charts */}
      <section className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0" aria-labelledby="charts-heading">
        <h2 id="charts-heading" className="font-mono text-sm font-medium text-gray-200">Real-Time Metrics</h2>
        
        <MetricChart
          series={latencySeries}
          title="Latency (P50 / P95 / P99)"
          yLabel="ms"
          color="#06b6d4"
          dataTestId="telemetry-chart-latency"
          timeRange={timeRange}
          virtualTime={virtualTime}
          threshold={150}
        />

        <MetricChart
          series={errorSeries}
          title="Error Rate (5xx %)"
          yLabel="%"
          color="#ef4444"
          dataTestId="telemetry-chart-errors"
          timeRange={timeRange}
          virtualTime={virtualTime}
          threshold={0.1}
        />

        <MetricChart
          series={saturationSeries}
          title="Resource Saturation (CPU %)"
          yLabel="%"
          color="#f59e0b"
          dataTestId="telemetry-chart-saturation"
          timeRange={timeRange}
          virtualTime={virtualTime}
          threshold={80}
        />
      </section>
    </div>
  );
}