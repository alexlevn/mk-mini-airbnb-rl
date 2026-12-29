import { expect, test } from "@playwright/test";

test.describe("Web starter shell and /health readiness", () => {
  test("desktop viewport shows connected API health with no horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Mini-airbnb Web Foundation" }),
    ).toBeVisible();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
    await expect(page.getByText("connected", { exact: true })).toBeVisible();
    await expect(page.getByText("127.0.0.1:11414")).toBeVisible();

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);
  });

  test("mobile viewport renders cleanly without horizontal overflow and keeps tap targets >= 40px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");

    await expect(page.getByText("Connected", { exact: true })).toBeVisible();

    const refreshButton = page.getByRole("button", { name: "Refresh status" });
    await expect(refreshButton).toBeVisible();

    const buttonBox = await refreshButton.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(buttonBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);
  });

  test("shows English offline error with Retry and recovers when /health is reachable again", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.route("**/health", async (route) => {
      await route.abort("failed");
    });

    await page.goto("/");

    const alertRegion = page
      .getByRole("region", { name: "Local API Connection" })
      .getByRole("alert");
    await expect(alertRegion).toBeVisible();
    await expect(alertRegion).toContainText("Local API unavailable");

    const retryButton = page.getByRole("button", { name: "Retry" });
    await expect(retryButton).toBeVisible();
    const retryBox = await retryButton.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute("**/health");
    await retryButton.click();

    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
    await expect(alertRegion).toBeHidden();
  });
});
