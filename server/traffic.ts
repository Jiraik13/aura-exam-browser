import { NextFunction, Request, Response } from 'express';

export interface TrafficHistoryPoint {
  timestamp: string;
  rps: number;
  avgLatencyMs: number;
  inFlight: number;
}

interface RequestSample {
  endedAt: number;
  durationMs: number;
  statusCode: number;
}

const MAX_SAMPLES = 4000;
const HISTORY_INTERVAL_MS = 5000;
const MAX_HISTORY_POINTS = 12;

let activeInFlight = 0;
let rateLimitedCount = 0;
let rejectedConcurrencyCount = 0;
let error5xxCount = 0;
let lastBucketFlush = Date.now();
const recentSamples: RequestSample[] = [];
const recentHistory: TrafficHistoryPoint[] = [];

function flushHistoryIfNeeded(now: number): void {
  if (now - lastBucketFlush < HISTORY_INTERVAL_MS) return;
  lastBucketFlush = now;

  const cutoff5s = now - HISTORY_INTERVAL_MS;
  const windowSamples = recentSamples.filter((s) => s.endedAt >= cutoff5s);
  const rps = Number((windowSamples.length / (HISTORY_INTERVAL_MS / 1000)).toFixed(2));
  const avgLatencyMs =
    windowSamples.length > 0
      ? Math.round(
          windowSamples.reduce((acc, s) => acc + s.durationMs, 0) / windowSamples.length,
        )
      : 0;

  recentHistory.push({
    timestamp: new Date(now).toISOString(),
    rps,
    avgLatencyMs,
    inFlight: activeInFlight,
  });
  if (recentHistory.length > MAX_HISTORY_POINTS) {
    recentHistory.shift();
  }
}

export function trafficMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Skip telemetry self-polling from inflating load spikes
  if (req.path === '/admin/traffic') {
    next();
    return;
  }

  const startNs = process.hrtime.bigint();
  activeInFlight += 1;

  let finalized = false;
  const finalize = () => {
    if (finalized) return;
    finalized = true;
    activeInFlight = Math.max(0, activeInFlight - 1);

    const endedAt = Date.now();
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    if (res.statusCode >= 500) {
      error5xxCount += 1;
    }

    recentSamples.push({
      endedAt,
      durationMs,
      statusCode: res.statusCode,
    });

    if (recentSamples.length > MAX_SAMPLES) {
      recentSamples.splice(0, recentSamples.length - MAX_SAMPLES);
    }
    flushHistoryIfNeeded(endedAt);
  };

  res.on('finish', finalize);
  res.on('close', finalize);
  next();
}

export function recordRateLimited(): void {
  rateLimitedCount += 1;
}

export function recordConcurrencyRejected(): void {
  rejectedConcurrencyCount += 1;
}

export function getTrafficSnapshot(runtime: {
  onlineUsers: number;
  inProgressExams: number;
  lockedExams: number;
  mysqlPoolLimit: number;
  examCacheActive: boolean;
  maxConcurrentExamSessions: number;
}) {
  const now = Date.now();
  flushHistoryIfNeeded(now);

  // Prune samples older than 60s
  const cutoff60s = now - 60_000;
  while (recentSamples.length > 0 && recentSamples[0].endedAt < cutoff60s) {
    recentSamples.shift();
  }

  const cutoff10s = now - 10_000;
  const samples10s = recentSamples.filter((s) => s.endedAt >= cutoff10s);
  const requestsLast10s = samples10s.length;
  const requestsLast60s = recentSamples.length;
  const rpsCurrent = Number((requestsLast10s / 10).toFixed(2));

  const durations = (samples10s.length > 0 ? samples10s : recentSamples)
    .map((s) => s.durationMs)
    .sort((a, b) => a - b);

  const avgLatencyMs =
    durations.length > 0
      ? Math.round(durations.reduce((acc, d) => acc + d, 0) / durations.length)
      : 0;
  const p95Idx = durations.length > 0 ? Math.min(durations.length - 1, Math.floor(durations.length * 0.95)) : 0;
  const p95LatencyMs = durations.length > 0 ? Math.round(durations[p95Idx]) : 0;

  const mem = process.memoryUsage();
  const memoryRssMb = Math.round(mem.rss / (1024 * 1024));
  const memoryHeapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));

  const capacityRatio =
    runtime.maxConcurrentExamSessions > 0
      ? runtime.inProgressExams / runtime.maxConcurrentExamSessions
      : 0;

  let loadLevel: 'normal' | 'elevated' | 'high' = 'normal';
  if (p95LatencyMs > 500 || activeInFlight >= 40 || capacityRatio >= 0.85 || rpsCurrent >= 60) {
    loadLevel = 'high';
  } else if (
    p95LatencyMs > 180 ||
    activeInFlight >= 15 ||
    capacityRatio >= 0.6 ||
    rpsCurrent >= 25
  ) {
    loadLevel = 'elevated';
  }

  return {
    capturedAt: new Date(now).toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    loadLevel,
    activeInFlight,
    requestsLast10s,
    requestsLast60s,
    rpsCurrent,
    avgLatencyMs,
    p95LatencyMs,
    rateLimitedCount,
    rejectedConcurrencyCount,
    error5xxCount,
    onlineUsers: runtime.onlineUsers,
    inProgressExams: runtime.inProgressExams,
    lockedExams: runtime.lockedExams,
    memoryRssMb,
    memoryHeapUsedMb,
    mysqlPoolLimit: runtime.mysqlPoolLimit,
    examCacheActive: runtime.examCacheActive,
    recentHistory: [...recentHistory],
  };
}
