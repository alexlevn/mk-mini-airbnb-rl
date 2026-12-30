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
  }, options.intervalMs);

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
