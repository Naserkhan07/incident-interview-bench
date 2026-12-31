// src/engine/telemetryCurves.ts
// Helpers for generating and sampling incident telemetry curves.

import type { MetricPoint, TelemetrySeries } from '../types/incident';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(start: number, end: number, progress: number): number {
  return start + (end - start) * clamp(progress, 0, 1);
}

export function createMetricPoint(timestamp: number, overrides: Partial<MetricPoint> = {}): MetricPoint {
  return {
    timestamp,
    p50: 0,
    p95: 0,
    p99: 0,
    errorRate: 0,
    qps: 0,
    cpuPercent: 0,
    memoryPercent: 0,
    connectionPoolUsed: 0,
    connectionPoolMax: 100,
    ...overrides,
  };
}

export function generateLinearSeries(
  start: number,
  end: number,
  step: number,
  factory: (timestamp: number, progress: number) => Partial<MetricPoint> = () => ({}),
): MetricPoint[] {
  const points: MetricPoint[] = [];
  if (step <= 0 || end < start) {
    return points;
  }

  for (let timestamp = start; timestamp <= end; timestamp += step) {
    const progress = end === start ? 1 : (timestamp - start) / (end - start);
    points.push(createMetricPoint(timestamp, factory(timestamp, progress)));
  }

  if (points.length === 0 || points[points.length - 1].timestamp !== end) {
    points.push(createMetricPoint(end, factory(end, 1)));
  }

  return points;
}

export function generateTelemetrySeries(
  durationSeconds = 300,
  stepSeconds = 5,
): TelemetrySeries {
  const latency = generateLinearSeries(0, durationSeconds, stepSeconds, (timestamp, progress) => ({
    p50: lerp(40, 120, progress),
    p95: lerp(90, 450, progress),
    p99: lerp(150, 900, progress),
    errorRate: lerp(0.1, 4.5, progress),
    qps: lerp(1200, 900, progress),
    cpuPercent: lerp(35, 82, progress),
    memoryPercent: lerp(42, 78, progress),
    connectionPoolUsed: Math.round(lerp(20, 95, progress)),
    connectionPoolMax: 100,
  }));

  const errors = latency.map((point) => ({ ...point }));
  const saturation = latency.map((point) => ({ ...point }));
  const traffic = latency.map((point) => ({ ...point }));

  return { latency, errors, saturation, traffic };
}

export function findNearestMetricPoint(points: MetricPoint[], timestamp: number): MetricPoint | undefined {
  if (points.length === 0) {
    return undefined;
  }

  return points.reduce((nearest, point) => {
    return Math.abs(point.timestamp - timestamp) < Math.abs(nearest.timestamp - timestamp)
      ? point
      : nearest;
  });
}

export function getMetricAtTime(series: TelemetrySeries, timestamp: number): MetricPoint | undefined {
  return findNearestMetricPoint(series.latency, timestamp);
}