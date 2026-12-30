import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CONFIG,
  parseConfig,
  startPeriodicMaintenanceJob,
  type MaintenanceRunResult,
} from "./index.js";

describe("startPeriodicMaintenanceJob", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns an inactive no-op controller when intervalMs is 0 or negative", async () => {
    vi.useFakeTimers();
    const run = vi.fn<() => Promise<MaintenanceRunResult>>();

    const disabledZero = startPeriodicMaintenanceJob({
      intervalMs: 0,
      run,
    });
    expect(disabledZero.isRunning()).toBe(false);

    const disabledNegative = startPeriodicMaintenanceJob({
      intervalMs: -1_000,
      run,
    });
    expect(disabledNegative.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).not.toHaveBeenCalled();

    disabledZero.stop();
    disabledNegative.stop();
    expect(disabledZero.isRunning()).toBe(false);
  });

  it("skips overlapping ticks while a previous run is still in flight", async () => {
    vi.useFakeTimers();
    let resolveFirstRun: ((result: MaintenanceRunResult) => void) | undefined;
    const run = vi.fn<() => Promise<MaintenanceRunResult>>(() => {
      if (!resolveFirstRun) {
        return new Promise<MaintenanceRunResult>((resolve) => {
          resolveFirstRun = resolve;
        });
      }
      return Promise.resolve({
        expiredCount: 1,
        completedCount: 0,
        ranAt: new Date("2027-06-10T12:00:00.000Z"),
      });
    });

    const controller = startPeriodicMaintenanceJob({
      intervalMs: 1_000,
      run,
    });
    expect(controller.isRunning()).toBe(true);

    // Three interval ticks fire while the first promise has not resolved yet -> still only 1 call.
    await vi.advanceTimersByTimeAsync(3_100);
    expect(run).toHaveBeenCalledTimes(1);

    resolveFirstRun?.({
      expiredCount: 0,
      completedCount: 0,
      ranAt: new Date("2027-06-10T11:59:00.000Z"),
    });
    await Promise.resolve();
    await Promise.resolve();

    // Next tick runs cleanly once inFlight is cleared.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);

    controller.stop();
    expect(controller.isRunning()).toBe(false);
  });

  it("stops cleanly after stop() and ignores subsequent ticks", async () => {
    vi.useFakeTimers();
    const run = vi.fn<() => Promise<MaintenanceRunResult>>(() =>
      Promise.resolve({
        expiredCount: 0,
        completedCount: 0,
        ranAt: new Date("2027-06-10T12:00:00.000Z"),
      }),
    );

    const controller = startPeriodicMaintenanceJob({
      intervalMs: 500,
      run,
    });

    await vi.advanceTimersByTimeAsync(1_050);
    expect(run).toHaveBeenCalledTimes(2);

    controller.stop();
    controller.stop();
    expect(controller.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("catches runner rejections via onError without crashing and recovers on next tick", async () => {
    vi.useFakeTimers();
    const failure = new Error("transient db disconnect");
    let attempts = 0;
    const run = vi.fn<() => Promise<MaintenanceRunResult>>(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(failure);
      }
      return Promise.resolve({
        expiredCount: 2,
        completedCount: 0,
        ranAt: new Date("2027-06-10T12:01:00.000Z"),
      });
    });
    const onError = vi.fn();

    const controller = startPeriodicMaintenanceJob({
      intervalMs: 1_000,
      run,
      onError,
    });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);

    controller.stop();
  });

  it("clamps oversized intervalMs to 32-bit timer max so setInterval does not fire every 1ms", async () => {
    vi.useFakeTimers();
    const run = vi.fn<() => Promise<MaintenanceRunResult>>(() =>
      Promise.resolve({
        expiredCount: 0,
        completedCount: 0,
        ranAt: new Date("2027-06-10T12:00:00.000Z"),
      }),
    );

    const controller = startPeriodicMaintenanceJob({
      intervalMs: 5_000_000_000,
      run,
    });
    expect(controller.isRunning()).toBe(true);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).not.toHaveBeenCalled();

    controller.stop();
  });
});

describe("parseConfig MAINTENANCE_INTERVAL_MS", () => {
  it("defaults to 60_000 ms and allows 0 to disable background sweeps", () => {
    expect(DEFAULT_CONFIG.maintenanceIntervalMs).toBe(60_000);
    expect(parseConfig({}).maintenanceIntervalMs).toBe(60_000);
    expect(parseConfig({ MAINTENANCE_INTERVAL_MS: "   " }).maintenanceIntervalMs).toBe(60_000);
    expect(parseConfig({ MAINTENANCE_INTERVAL_MS: "0 # disable in tests" }).maintenanceIntervalMs).toBe(0);
    expect(parseConfig({ MAINTENANCE_INTERVAL_MS: "15000" }).maintenanceIntervalMs).toBe(15_000);
  });

  it("rejects negative or non-numeric MAINTENANCE_INTERVAL_MS and only names the variable", () => {
    const badValues = ["-1000", "abc", "12.5", "9999999999999"];
    for (const badValue of badValues) {
      let caughtMessage = "";
      try {
        parseConfig({ MAINTENANCE_INTERVAL_MS: badValue });
      } catch (err) {
        caughtMessage = err instanceof Error ? err.message : String(err);
      }
      expect(caughtMessage).toContain("MAINTENANCE_INTERVAL_MS");
      expect(caughtMessage).not.toContain(badValue);
    }
  });
});
