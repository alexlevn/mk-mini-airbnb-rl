export interface MaintenanceRunResult {
  readonly expiredCount: number;
  readonly completedCount: number;
  readonly ranAt: Date;
}

export type MaintenanceRunner = (now?: Date) => Promise<MaintenanceRunResult>;

export interface PeriodicMaintenanceController {
  stop(): void;
  isRunning(): boolean;
}

export interface PeriodicMaintenanceJobOptions {
  readonly intervalMs: number;
  readonly run: MaintenanceRunner;
  readonly onError?: (error: unknown) => void;
}

const MAX_SET_INTERVAL_MS = 2_147_483_647;

export function startPeriodicMaintenanceJob(
  options: PeriodicMaintenanceJobOptions,
): PeriodicMaintenanceController {
  if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
    return {
      stop(): void {
        // No-op when periodic maintenance is disabled (intervalMs <= 0).
      },
      isRunning(): boolean {
        return false;
      },
    };
  }

  // Clamp to Node's 32-bit signed timer ceiling so oversized values never overflow to 1ms.
  const effectiveIntervalMs = Math.min(Math.trunc(options.intervalMs), MAX_SET_INTERVAL_MS);
  if (effectiveIntervalMs <= 0) {
    return {
      stop(): void {
        // No-op for sub-millisecond intervals that truncate to 0.
      },
      isRunning(): boolean {
        return false;
      },
    };
  }

  let stopped = false;
  let inFlight = false;

  const timer = setInterval(() => {
    // Skip overlapping ticks so slow DB sweeps never stack concurrent maintenance runs.
    if (stopped || inFlight) {
      return;
    }

    inFlight = true;
    void Promise.resolve()
      .then(() => options.run())
      .catch((error: unknown) => {
        try {
          options.onError?.(error);
        } catch {
          // Never let an error logger crash the periodic maintenance loop.
        }
      })
      .finally(() => {
        inFlight = false;
      });
  }, effectiveIntervalMs);

  // Unref so the background interval never blocks graceful Node process shutdown.
  if (typeof timer.unref === "function") {
    timer.unref();
  }

  return {
    stop(): void {
      if (stopped) {
        return;
      }
      stopped = true;
      clearInterval(timer);
    },
    isRunning(): boolean {
      return !stopped;
    },
  };
}
