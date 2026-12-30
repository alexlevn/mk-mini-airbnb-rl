import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function getUtcMonthOffset(deltaMonths: number): string {
  const now = new Date();
  const totalMonths =
    now.getUTCFullYear() * 12 + now.getUTCMonth() + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = totalMonths - year * 12 + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function formatUtcIsoDate(isoDate: string): string {
  const [yearStr, monthStr, dayStr] = isoDate.split("-");
  const date = new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)),
  );
  return UTC_DISPLAY_DATE_FORMATTER.format(date);
}

async function registerAndSwitchToHost(
  page: Page,
  params: { fullName: string; email: string; password: string },
): Promise<void> {
  await page.goto("/auth/register");
  await page.getByLabel("Full name").fill(params.fullName);
  await page.getByLabel("Email").fill(params.email);
  await page.getByLabel("Password").fill(params.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  const switchModePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/profile/mode") &&
      response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Switch to Host" }).click();
  expect((await switchModePromise).status()).toBe(200);

  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Host Hub" })
    .click();
  await expect(page).toHaveURL("/host");
}

async function registerHostAndCreateDraftViaApi(
  page: Page,
  params: { fullName: string; email: string; password: string; title: string },
): Promise<string> {
  const registerRes = await page.request.post(
    `${E2E_API_BASE_URL}/api/v1/auth/register`,
    {
      data: {
        full_name: params.fullName,
        email: params.email,
        password: params.password,
      },
    },
  );
  expect(registerRes.status()).toBe(201);

  const modeRes = await page.request.patch(
    `${E2E_API_BASE_URL}/api/v1/profile/mode`,
    {
      data: { active_mode: "host" },
    },
  );
  expect(modeRes.status()).toBe(200);

  const createListingRes = await page.request.post(
    `${E2E_API_BASE_URL}/api/v1/host/listings`,
    {
      data: {
        title: params.title,
        description: "Sunny apartment ready for calendar tests.",
        property_type: "apartment",
        city: "Seattle",
        neighborhood: "Capitol Hill",
        full_address: "420 Pine St, Unit 3B",
        check_in_instructions: "Lockbox at front door.",
        house_rules: "No smoking indoors.",
        max_guests: 2,
        bedrooms: 1,
        beds: 1,
        bathrooms: 1,
        amenities: ["wifi", "kitchen"],
        nightly_price_cents: 12500,
        cleaning_fee_cents: 2500,
        min_nights: 1,
        cancellation_policy: "flexible",
      },
    },
  );
  expect(createListingRes.status()).toBe(201);
  const createdBody = (await createListingRes.json()) as {
    listing: { id: string };
  };
  return createdBody.listing.id;
}

test.describe("Host listing availability calendar", () => {
  const contextsToClose: BrowserContext[] = [];

  test.afterEach(async () => {
    while (contextsToClose.length > 0) {
      const ctx = contextsToClose.pop();
      await ctx?.close();
    }
  });

  test("AC-P0-3.1 & AC-P0-3.3: blocks and unblocks dates with persistence across reload and enforces host ownership", async ({
    browser,
    page,
  }) => {
    const hostAEmail = uniqueEmail("e2e-cal-host-a");
    const hostBEmail = uniqueEmail("e2e-cal-host-b");
    const title = `Harbor Calendar Loft ${randomUUID().slice(0, 6)}`;
    const nextMonth = getUtcMonthOffset(1);
    const day20Iso = `${nextMonth}-20`;
    const day21Iso = `${nextMonth}-21`;
    const day20Label = formatUtcIsoDate(day20Iso);
    const day21Label = formatUtcIsoDate(day21Iso);

    await page.setViewportSize({ width: 1280, height: 900 });
    await registerAndSwitchToHost(page, {
      fullName: "Morgan Host A",
      email: hostAEmail,
      password: "Password123!",
    });

    await page.getByRole("link", { name: "Create listing" }).click();
    await expect(page).toHaveURL("/host/listings/new");

    await page.getByLabel("Title").fill(title);
    await page
      .getByLabel("Description")
      .fill("Bright harbor loft with panoramic windows.");
    await page.getByLabel("City").fill("Seattle");
    await page.getByLabel("Neighborhood").fill("Belltown");
    await page.getByLabel("Full street address").fill("742 Evergreen Terrace");
    await page.getByLabel("Nightly price (USD)").fill("140");

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/host/listings") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Save draft" }).click();
    expect((await createResponsePromise).status()).toBe(201);
    await expect(page).toHaveURL(/\/host\/listings\/[^/]+\/edit$/);

    const listingIdMatch = /\/host\/listings\/([^/]+)\/edit$/.exec(page.url());
    expect(listingIdMatch).not.toBeNull();
    const listingId = listingIdMatch?.[1] ?? "";

    // Verify Manage calendar link is exposed on the editor, then open via /host dashboard.
    await expect(
      page.getByRole("link", { name: "Manage calendar" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back to Host Workspace" }).click();
    await expect(page).toHaveURL("/host");

    const listingCard = page.getByRole("article", { name: title });
    await expect(listingCard).toBeVisible();
    await listingCard.getByRole("link", { name: "Manage calendar" }).click();
    await expect(page).toHaveURL(`/host/listings/${listingId}/calendar`);

    const calendarRegion = page.getByRole("region", {
      name: "Monthly availability calendar",
    });
    const manageRegion = page.getByRole("region", {
      name: "Manage selected dates",
    });

    // Advance to next month so target dates 20-21 are cleanly in the future.
    const nextMonthLoadPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${nextMonth}`) &&
        response.request().method() === "GET",
    );
    await calendarRegion.getByRole("button", { name: "Next month" }).click();
    expect((await nextMonthLoadPromise).status()).toBe(200);

    await calendarRegion
      .getByRole("button", { name: `${day20Label} — Available` })
      .click();
    await calendarRegion
      .getByRole("button", { name: `${day21Label} — Available` })
      .click();

    await manageRegion.getByLabel("Reason (optional)").fill("Owner vacation");

    const blockPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/api/v1/host/listings/${listingId}/calendar/blocked-dates`) &&
        response.request().method() === "POST",
    );
    const reloadAfterBlockPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${nextMonth}`) &&
        response.request().method() === "GET",
    );
    await manageRegion
      .getByRole("button", { name: "Block dates", exact: true })
      .click();
    expect((await blockPromise).status()).toBe(200);
    expect((await reloadAfterBlockPromise).status()).toBe(200);

    const day20Blocked = calendarRegion.getByRole("button", {
      name: `${day20Label} — Blocked: Owner vacation`,
    });
    const day21Blocked = calendarRegion.getByRole("button", {
      name: `${day21Label} — Blocked: Owner vacation`,
    });
    await expect(day20Blocked).toHaveAttribute("data-status", "blocked");
    await expect(day21Blocked).toHaveAttribute("data-status", "blocked");

    // Reload page and confirm Blocked status and reason persist from PostgreSQL.
    await page.reload();
    const nextMonthAfterReloadPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${nextMonth}`) &&
        response.request().method() === "GET",
    );
    await calendarRegion.getByRole("button", { name: "Next month" }).click();
    expect((await nextMonthAfterReloadPromise).status()).toBe(200);

    await expect(day20Blocked).toHaveAttribute("data-status", "blocked");
    await expect(day21Blocked).toHaveAttribute("data-status", "blocked");

    // Re-select days 20-21, verify reason displays, then unblock and confirm persistence.
    await day20Blocked.click();
    await day21Blocked.click();
    await expect(manageRegion).toContainText("Owner vacation");

    const unblockPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(
            `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
          ) && response.request().method() === "DELETE",
    );
    const reloadAfterUnblockPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${nextMonth}`) &&
        response.request().method() === "GET",
    );
    await manageRegion
      .getByRole("button", { name: "Unblock dates", exact: true })
      .click();
    expect((await unblockPromise).status()).toBe(200);
    expect((await reloadAfterUnblockPromise).status()).toBe(200);

    const day20Available = calendarRegion.getByRole("button", {
      name: `${day20Label} — Available`,
    });
    const day21Available = calendarRegion.getByRole("button", {
      name: `${day21Label} — Available`,
    });
    await expect(day20Available).toHaveAttribute("data-status", "available");
    await expect(day21Available).toHaveAttribute("data-status", "available");

    await page.goto(`/host/listings/${listingId}/calendar?month=${nextMonth}`);
    await expect(day20Available).toHaveAttribute("data-status", "available");
    await expect(day21Available).toHaveAttribute("data-status", "available");

    // AC-P0-3.3: Another host must be blocked from viewing or mutating Host A's calendar.
    const hostBContext = await browser.newContext();
    contextsToClose.push(hostBContext);
    const hostBRegisterRes = await hostBContext.request.post(
      `${E2E_API_BASE_URL}/api/v1/auth/register`,
      {
        data: {
          full_name: "Casey Host B",
          email: hostBEmail,
          password: "Password123!",
        },
      },
    );
    expect(hostBRegisterRes.status()).toBe(201);

    const hostBPage = await hostBContext.newPage();
    await hostBPage.goto(`/host/listings/${listingId}/calendar`);

    // Scope alert to <main> so Next.js #__next-route-announcer__ is never matched.
    const forbiddenAlert = hostBPage.locator("main").getByRole("alert");
    await expect(forbiddenAlert).toBeVisible();
    await expect(forbiddenAlert).toContainText(
      "You do not have permission to manage this listing's calendar",
    );

    const hostBBlockRes = await hostBContext.request.post(
      `${E2E_API_BASE_URL}/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        data: {
          start_date: day20Iso,
          end_date: day21Iso,
          reason: "Unauthorized attempt",
        },
      },
    );
    expect(hostBBlockRes.status()).toBe(403);

    const hostBUnblockRes = await hostBContext.request.delete(
      `${E2E_API_BASE_URL}/api/v1/host/listings/${listingId}/calendar/blocked-dates?start_date=${day20Iso}&end_date=${day21Iso}`,
    );
    expect(hostBUnblockRes.status()).toBe(403);
  });

  test("AC-P0-3.2 mobile 375x812: renders without horizontal overflow, displays 409 confirmed conflict banner, and recovers via >= 44px Retry", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-cal-mobile");
    const title = `Compact Calendar Studio ${randomUUID().slice(0, 6)}`;
    const nextMonth = getUtcMonthOffset(1);
    const monthAfterNext = getUtcMonthOffset(2);
    const day20Iso = `${nextMonth}-20`;
    const day21Iso = `${nextMonth}-21`;
    const day20Label = formatUtcIsoDate(day20Iso);
    const day21Label = formatUtcIsoDate(day21Iso);

    await page.setViewportSize({ width: 375, height: 812 });
    const listingId = await registerHostAndCreateDraftViaApi(page, {
      fullName: "Riley Mobile Host",
      email,
      password: "Password123!",
      title,
    });

    await page.goto(`/host/listings/${listingId}/calendar?month=${nextMonth}`);

    const calendarRegion = page.getByRole("region", {
      name: "Monthly availability calendar",
    });
    const manageRegion = page.getByRole("region", {
      name: "Manage selected dates",
    });

    await expect(
      calendarRegion.getByRole("button", { name: `${day20Label} — Available` }),
    ).toBeVisible();

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);

    // Select days 20-21 and simulate a 409 CALENDAR_DATE_CONFIRMED conflict from server.
    await calendarRegion
      .getByRole("button", { name: `${day20Label} — Available` })
      .click();
    await calendarRegion
      .getByRole("button", { name: `${day21Label} — Available` })
      .click();

    await page.route(
      "**/api/v1/host/listings/*/calendar/blocked-dates",
      async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "CALENDAR_DATE_CONFIRMED",
                message:
                  "Cannot block dates that already have a confirmed booking.",
                details: {
                  conflicting_dates: [day20Iso, day21Iso],
                },
              },
            }),
          });
          return;
        }
        await route.continue();
      },
    );

    await manageRegion
      .getByRole("button", { name: "Block dates", exact: true })
      .click();

    const conflictAlert = manageRegion.getByRole("alert");
    await expect(conflictAlert).toBeVisible();
    await expect(conflictAlert).toContainText(
      "Cannot block dates that already have a confirmed booking.",
    );
    await expect(conflictAlert).toContainText(day20Label);
    await expect(conflictAlert).toContainText(day21Label);

    await page.unroute("**/api/v1/host/listings/*/calendar/blocked-dates");

    // Simulate network failure when switching to next month, then recover via >= 44px Retry.
    await page.route(
      `**/api/v1/host/listings/${listingId}/calendar*`,
      async (route) => {
        if (route.request().method() === "GET") {
          await route.abort("failed");
          return;
        }
        await route.continue();
      },
    );

    await calendarRegion.getByRole("button", { name: "Next month" }).click();

    const calendarAlert = calendarRegion.getByRole("alert");
    await expect(calendarAlert).toBeVisible();
    await expect(calendarAlert).toContainText(
      "Unable to reach the local Mini-airbnb API",
    );

    const retryButton = calendarRegion.getByRole("button", { name: "Retry" });
    await expect(retryButton).toBeVisible();
    const retryBox = await retryButton.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await page.unroute(`**/api/v1/host/listings/${listingId}/calendar*`);

    const retryLoadPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${monthAfterNext}`) &&
        response.request().method() === "GET",
    );
    await retryButton.click();
    expect((await retryLoadPromise).status()).toBe(200);

    await expect(calendarAlert).toHaveCount(0);
    await expect(
      calendarRegion.getByRole("button", {
        name: `${formatUtcIsoDate(`${monthAfterNext}-01`)} — Available`,
      }),
    ).toBeVisible();
  });
});
