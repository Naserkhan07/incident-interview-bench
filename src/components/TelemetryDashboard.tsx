import React, { useMemo, useState } from 'react';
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
    if (metrics.errorRate > 0.1 || metrics.p99 > 5000) return 'critical';
    if (metrics.errorRate > 0.02 || metrics.p99 > 1000) return 'degraded';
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
                    <div className={`font-mono text-sm font-medium ${metrics.p99 > 1000 ? 'text-red-400' : metrics.p99 > 500 ? 'text-amber-400' : 'text-green-400'}`}>
                      {metrics.p99.toFixed(0)}ms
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
                      <div className={`font-mono text-sm font-medium ${metrics.connectionPoolUsed && metrics.connectionPoolUsed / (metrics.connectionPoolMax || 1) > 0.9 ? 'text-red-400' : 'text-green-400'}`}>
                        {metrics.connectionPoolUsed ?? 0}/{metrics.connectionPoolMax ?? 0}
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
  valueKey,
  title,
  yLabel,
  color,
  dataTestId,
  timeRange,
  virtualTime,
  threshold,
}: {
  series: MetricPoint[];
  valueKey: keyof MetricPoint;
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
    let data = series.map((p) => ({ timestamp: p.timestamp, value: Number(p[valueKey] ?? 0) }));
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
  }, [series, valueKey, timeRange, virtualTime, threshold]);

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

          <g stroke="currentColor" strokeWidth="0.5" opacity="0.1">
            {yTicks.map((v, i) => (
              <line key={i} x1={CHART_PADDING.left} y1={yScale(v)} x2={width - CHART_PADDING.right} y2={yScale(v)} />
            ))}
            {xTicks.map((t, i) => (
              <line key={i} x1={xScale(t)} y1={CHART_PADDING.top} x2={xScale(t)} y2={CHART_PADDING.top + innerHeight} />
            ))}
          </g>

          {thresholdPath && (
            <path
              d={thresholdPath}
              strokeWidth="1"
              strokeDasharray="4,4"
              opacity="0.5"
              stroke={color}
            />
          )}

          {points.length > 1 && (
            <path
              d={`${pathData} L ${xScale(points[points.length - 1].timestamp)} ${CHART_PADDING.top + innerHeight} L ${CHART_PADDING.left} ${CHART_PADDING.top + innerHeight} Z`}
              fill={`url(#gradient-${dataTestId})`}
            />
          )}

          {pathData && (
            <path d={pathData} stroke={color} strokeWidth="2" fill="none" />
          )}
        </svg>
      </div>
    </div>
  );
}

function generateMetricPoint(timestamp: number, base: number, variance: number): MetricPoint {
  return {
    timestamp,
    p50: Math.max(0, base + (Math.random() - 0.5) * variance),
    p95: Math.max(0, base + (Math.random() - 0.5) * variance + variance * 0.5),
    p99: Math.max(0, base + (Math.random() - 0.5) * variance + variance * 1.0),
    errorRate: Math.max(0, Math.min(1, (Math.random() - 0.5) * 0.2)),
    qps: Math.max(0, base * 10 + (Math.random() - 0.5) * variance * 10),
    cpuPercent: Math.max(0, Math.min(100, 40 + (Math.random() - 0.5) * 40)),
    memoryPercent: Math.max(0, Math.min(100, 50 + (Math.random() - 0.5) * 30)),
    connectionPoolUsed: Math.max(0, 50 + (Math.random() - 0.5) * 40),
    connectionPoolMax: 100,
  };
}

function generateSeries(virtualTime: number, count: number, base: number, variance: number): MetricPoint[] {
  const points: MetricPoint[] = [];
  const start = virtualTime - count * 60;
  for (let i = 0; i < count; i++) {
    points.push(generateMetricPoint(start + i * 60, base, variance));
  }
  return points;
}

export default function TelemetryDashboard() {
  const [timeRange, setTimeRange] = useState<TimeRange>('5m');
  const [virtualTime, setVirtualTime] = useState(3600);

  const services = TOPOLOGY_SERVICES as unknown as ServiceDefinition[];

  const currentMetrics = useMemo(() => {
    const map = new Map<string, MetricPoint>();
    for (const svc of services) {
      map.set(svc.id, generateMetricPoint(virtualTime, 200, 100));
    }
    return map;
  }, [services, virtualTime]);

  const series = useMemo(() => {
    return {
      latency: generateSeries(virtualTime, 60, 200, 100),
      errors: generateSeries(virtualTime, 60, 50, 20),
      saturation: generateSeries(virtualTime, 60, 60, 30),
      traffic: generateSeries(virtualTime, 60, 300, 150),
    };
  }, [virtualTime]);

  const hasCritical = Array.from(currentMetrics.values()).some(
    (m) => m.errorRate > 0.1 || m.p99 > 5000
  );

  return (
    <div className="p-6 bg-gray-950 text-gray-100" data-testid="telemetry-dashboard">
      <div className="flex flex-col lg:flex-row gap-6">
        <div className="flex-1 lg:w-1/3 space-y-4">
          {hasCritical && (
            <AlertBanner message="Critical service degradation detected" severity="critical" />
          )}
          <TimeframeSelector value={timeRange} onChange={setTimeRange} />
          <ServiceTopology services={services} currentMetrics={currentMetrics} virtualTime={virtualTime} />
        </div>
        <div className="flex-1 lg:w-2/3 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <MetricChart
              series={series.latency}
              valueKey="p99"
              title="Latency P99"
              yLabel="ms"
              color="text-cyan-400"
              dataTestId="chart-latency-p99"
              timeRange={timeRange}
              virtualTime={virtualTime}
              threshold={1000}
            />
            <MetricChart
              series={series.errors}
              valueKey="errorRate"
              title="Error Rate"
              yLabel="ratio"
              color="text-red-400"
              dataTestId="chart-error-rate"
              timeRange={timeRange}
              virtualTime={virtualTime}
              threshold={0.05}
            />
            <MetricChart
              series={series.saturation}
              valueKey="cpuPercent"
              title="CPU Saturation"
              yLabel="%"
              color="text-amber-400"
              dataTestId="chart-cpu-saturation"
              timeRange={timeRange}
              virtualTime={virtualTime}
              threshold={80}
            />
            <MetricChart
              series={series.traffic}
              valueKey="qps"
              title="Traffic (QPS)"
              yLabel="qps"
              color="text-green-400"
              dataTestId="chart-traffic-qps"
              timeRange={timeRange}
              virtualTime={virtualTime}
            />
          </div>
        </div>
      </div>
    </div>
  );
}