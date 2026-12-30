import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequest,
  type APIRequestContext,
  type BrowserContext,
} from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const MAILPIT_API_BASE_URL = "http://127.0.0.1:18414";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

interface MailpitAddress {
  Address: string;
}

interface MailpitMessageSummary {
  ID: string;
  Subject?: string;
  To?: MailpitAddress[];
}

interface MailpitMessagesResponse {
  messages?: MailpitMessageSummary[];
}

interface MailpitMessageDetail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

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

async function createAccountContext(
  apiRequest: APIRequest,
  params: {
    fullName: string;
    email: string;
    password: string;
    switchToHost?: boolean;
  },
): Promise<APIRequestContext> {
  const ctx = await apiRequest.newContext({
    baseURL: E2E_API_BASE_URL,
  });

  const registerRes = await ctx.post("/api/v1/auth/register", {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(registerRes.status()).toBe(201);

  if (params.switchToHost) {
    const modeRes = await ctx.patch("/api/v1/profile/mode", {
      data: { active_mode: "host" },
    });
    expect(modeRes.status()).toBe(200);
  }

  return ctx;
}

async function seedPublishedListing(
  hostCtx: APIRequestContext,
  params: {
    title: string;
    city: string;
    neighborhood: string;
    fullAddress: string;
    checkInInstructions: string;
    blockedRange: { start_date: string; end_date: string; reason: string };
  },
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Sunlit designer loft with quiet workspace, espresso bar, and balcony.",
      property_type: "apartment",
      city: params.city,
      neighborhood: params.neighborhood,
      full_address: params.fullAddress,
      check_in_instructions: params.checkInInstructions,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "workspace"],
      nightly_price_cents: 15000,
      cleaning_fee_cents: 2500,
      min_nights: 2,
      cancellation_policy: "flexible",
    },
  });
  expect(createRes.status()).toBe(201);
  const created = (await createRes.json()) as { listing: { id: string } };
  const listingId = created.listing.id;

  const uploadRes = await hostCtx.post(
    `/api/v1/host/listings/${listingId}/photos`,
    {
      multipart: {
        photo: {
          name: "cover.png",
          mimeType: "image/png",
          buffer: VALID_PNG,
        },
        caption: "Main living area",
      },
    },
  );
  expect(uploadRes.status()).toBe(201);

  const publishRes = await hostCtx.patch(
    `/api/v1/host/listings/${listingId}/status`,
    {
      data: { status: "published" },
    },
  );
  expect(publishRes.status()).toBe(200);

  const blockRes = await hostCtx.post(
    `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
    {
      data: params.blockedRange,
    },
  );
  expect(blockRes.status()).toBe(200);

  return listingId;
}

async function waitForMailpitMessagesCount(
  request: APIRequestContext,
  recipientEmail: string,
  expectedCount: number,
): Promise<MailpitMessageDetail[]> {
  const targetEmail = recipientEmail.toLowerCase();
  let matchedIds: string[] = [];

  await expect
    .poll(
      async () => {
        const listRes = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages`,
        );
        if (!listRes.ok()) {
          return 0;
        }
        const payload = (await listRes.json()) as MailpitMessagesResponse;
        const matched = (payload.messages ?? []).filter((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );
        matchedIds = matched.map((message) => message.ID);
        return matchedIds.length;
      },
      {
        timeout: 5_000,
        message: `Expected at least ${expectedCount} Mailpit message(s) for ${targetEmail}`,
      },
    )
    .toBeGreaterThanOrEqual(expectedCount);

  const details: MailpitMessageDetail[] = [];
  for (const id of matchedIds) {
    const detailRes = await request.get(
      `${MAILPIT_API_BASE_URL}/api/v1/message/${id}`,
    );
    expect(detailRes.ok()).toBe(true);
    details.push((await detailRes.json()) as MailpitMessageDetail);
  }
  return details;
}

function assertNoPrivateBookingFields(payload: Record<string, unknown>): void {
  expect(payload).not.toHaveProperty("full_address");
  expect(payload).not.toHaveProperty("check_in_instructions");

  const listing = payload.listing as Record<string, unknown> | undefined;
  expect(listing).toBeDefined();
  expect(listing).not.toHaveProperty("full_address");
  expect(listing).not.toHaveProperty("check_in_instructions");

  const host = payload.host as Record<string, unknown> | undefined;
  expect(host).toBeDefined();
  expect(host).not.toHaveProperty("email");
  expect(host).not.toHaveProperty("phone");
}

test.describe("Guest booking requests and Trips screens", () => {
  const apiContextsToDispose: APIRequestContext[] = [];
  const browserContextsToClose: BrowserContext[] = [];

  test.afterEach(async () => {
    while (browserContextsToClose.length > 0) {
      const ctx = browserContextsToClose.pop();
      if (ctx) {
        await ctx.close();
      }
    }
    while (apiContextsToDispose.length > 0) {
      const ctx = apiContextsToDispose.pop();
      if (ctx) {
        await ctx.dispose();
      }
    }
  });

  test("AC-P0-5.2 / 5.4 / 5.5 / 4.3: submits pending booking, sends Mailpit email, allows overlapping pending, locks snapshots, hides private fields, and blocks host self-booking", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const nextMonth = getUtcMonthOffset(1);
    const checkIn = `${nextMonth}-10`;
    const checkOut = `${nextMonth}-12`;

    const hostEmail = uniqueEmail(`e2e-booking-host-${tag}`);
    const hostPassword = "Password123!";
    const guestAEmail = uniqueEmail(`e2e-booking-guesta-${tag}`);
    const guestBEmail = uniqueEmail(`e2e-booking-guestb-${tag}`);
    const guestPassword = "Password123!";

    const secretAddress = `774 Secret Maple Lane Unit ${tag}`;
    const secretInstructions = `Hidden lockbox code ${tag}-9921 behind planter.`;
    const listingTitle = `Harbor Loft ${tag}`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Hannah Host",
      email: hostEmail,
      password: hostPassword,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestACtx = await createAccountContext(playwright.request, {
      fullName: "Alex Guest",
      email: guestAEmail,
      password: guestPassword,
    });
    apiContextsToDispose.push(guestACtx);

    const guestBCtx = await createAccountContext(playwright.request, {
      fullName: "Blake Traveler",
      email: guestBEmail,
      password: guestPassword,
    });
    apiContextsToDispose.push(guestBCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Seattle",
      neighborhood: "Belltown",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
      blockedRange: {
        start_date: `${nextMonth}-20`,
        end_date: `${nextMonth}-21`,
        reason: "Owner maintenance",
      },
    });

    // Guest A signs in on desktop UI.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/auth/login");
    await page.getByLabel("Email").fill(guestAEmail);
    await page.getByLabel("Password").fill(guestPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/$/);

    const primaryNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    await expect(primaryNav.getByRole("link", { name: "Trips" })).toBeVisible();

    // Open listing detail, pick valid [10, 12) next month, 2 guests, add note, and submit booking.
    await page.goto(`/listings/${listingId}`);
    await expect(
      page.getByRole("heading", { level: 1, name: listingTitle }),
    ).toBeVisible();

    const quoteCard = page.getByRole("complementary");
    const quoteResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${listingId}/quote`) &&
        res.url().includes(`check_out=${checkOut}`) &&
        res.url().includes("guests=2") &&
        res.request().method() === "GET",
    );
    await quoteCard.getByLabel("Check-in").fill(checkIn);
    await quoteCard.getByLabel("Check-out").fill(checkOut);
    await quoteCard.getByLabel("Guests").fill("2");
    expect((await quoteResponsePromise).status()).toBe(200);
    await expect(quoteCard.getByText("Available for your dates")).toBeVisible();

    const guestNote = "Arriving around 4 PM";
    await quoteCard.getByLabel("Message for host (optional)").fill(guestNote);

    const createBookingPromise = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/v1/bookings") &&
        res.request().method() === "POST",
    );
    await quoteCard.getByRole("button", { name: "Request to book" }).click();
    const createBookingRes = await createBookingPromise;
    expect(createBookingRes.status()).toBe(201);
    const createdBody = (await createBookingRes.json()) as {
      booking: Record<string, unknown> & { id: string };
    };
    assertNoPrivateBookingFields(createdBody.booking);
    const bookingId = createdBody.booking.id;

    // Redirects to /trips/[id]?created=1 with confirmation banner, snapshots, and privacy notice.
    await expect(page).toHaveURL(
      new RegExp(`/trips/${bookingId}\\?created=1$`),
    );
    await expect(page.getByRole("main").getByRole("status")).toContainText(
      "Booking request sent! Your request is waiting for the host's response.",
    );
    await expect(page.getByText("Pending approval")).toBeVisible();
    await expect(page.getByText(/Expires .* UTC/)).toBeVisible();
    await expect(page.getByText("$150 × 2 nights")).toBeVisible();
    await expect(page.getByText("$25", { exact: true })).toBeVisible();
    await expect(page.getByText("$325", { exact: true })).toBeVisible();
    await expect(page.getByText("Flexible", { exact: true })).toBeVisible();
    await expect(page.getByText(guestNote)).toBeVisible();
    await expect(page.getByText("Belltown, Seattle")).toBeVisible();
    await expect(
      page.getByText(
        "Exact street address and check-in instructions are shared after the host confirms your booking.",
      ),
    ).toBeVisible();

    const detailBodyText = await page.locator("body").innerText();
    expect(detailBodyText).not.toContain(secretAddress);
    expect(detailBodyText).not.toContain(secretInstructions);
    expect(detailBodyText).not.toContain(hostEmail);

    // Verify API JSON responses also strictly omit private address/instructions/contact keys.
    const tripsApiRes = await guestACtx.get("/api/v1/bookings/trips");
    expect(tripsApiRes.status()).toBe(200);
    const tripsJson = (await tripsApiRes.json()) as {
      trips: Array<Record<string, unknown>>;
    };
    expect(tripsJson.trips).toHaveLength(1);
    const firstTrip = tripsJson.trips[0];
    expect(firstTrip).toBeDefined();
    if (firstTrip) {
      assertNoPrivateBookingFields(firstTrip);
    }

    const detailApiRes = await guestACtx.get(`/api/v1/bookings/${bookingId}`);
    expect(detailApiRes.status()).toBe(200);
    const detailJson = (await detailApiRes.json()) as {
      booking: Record<string, unknown>;
    };
    assertNoPrivateBookingFields(detailJson.booking);

    // Verify Host received first Mailpit email.
    const firstEmails = await waitForMailpitMessagesCount(
      request,
      hostEmail,
      1,
    );
    expect(firstEmails[0]?.Text).toContain(listingTitle);
    expect(firstEmails[0]?.Text).toContain("$325");

    // Guest B submits overlapping pending booking for the exact same [10, 12) dates.
    const guestBBookingRes = await guestBCtx.post("/api/v1/bookings", {
      data: {
        listing_id: listingId,
        check_in: checkIn,
        check_out: checkOut,
        guests_count: 2,
        guest_note: "Second overlapping pending request",
      },
    });
    expect(guestBBookingRes.status()).toBe(201);
    const guestBJson = (await guestBBookingRes.json()) as {
      booking: Record<string, unknown> & { status: string };
    };
    expect(guestBJson.booking.status).toBe("pending");
    assertNoPrivateBookingFields(guestBJson.booking);

    // Host receives second Mailpit email.
    await waitForMailpitMessagesCount(request, hostEmail, 2);

    // Host raises price and changes policy after bookings exist (AC-P0-5.5 snapshot immutability).
    const updateRes = await hostCtx.patch(`/api/v1/host/listings/${listingId}`, {
      data: {
        nightly_price_cents: 25000,
        cleaning_fee_cents: 6000,
        cancellation_policy: "strict",
      },
    });
    expect(updateRes.status()).toBe(200);

    // Guest A navigates to /trips via SiteHeader, sees locked-in $325 + Flexible, then opens detail.
    await primaryNav.getByRole("link", { name: "Trips" }).click();
    await expect(page).toHaveURL(/\/trips$/);

    const tripCard = page.getByRole("article", { name: listingTitle });
    await expect(tripCard).toBeVisible();
    await expect(tripCard.getByText("Pending approval")).toBeVisible();
    await expect(tripCard.getByText("$325")).toBeVisible();
    await expect(tripCard.getByText(/Flexible cancellation/)).toBeVisible();
    await expect(tripCard.getByText(/Expires .* UTC/)).toBeVisible();

    await tripCard.getByRole("link", { name: "View trip" }).click();
    await expect(page).toHaveURL(new RegExp(`/trips/${bookingId}$`));
    await expect(page.getByText("$150 × 2 nights")).toBeVisible();
    await expect(page.getByText("$25", { exact: true })).toBeVisible();
    await expect(page.getByText("$325", { exact: true })).toBeVisible();
    await expect(page.getByText("Flexible", { exact: true })).toBeVisible();

    // Host viewing own listing on UI sees self-booking guard instead of Request to book button.
    const hostBrowserCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await hostPage.goto("/auth/login");
    await hostPage.getByLabel("Email").fill(hostEmail);
    await hostPage.getByLabel("Password").fill(hostPassword);
    await hostPage.getByRole("button", { name: "Sign in" }).click();
    await expect(hostPage).toHaveURL(/\/$/);

    await hostPage.goto(`/listings/${listingId}`);
    const hostQuoteCard = hostPage.getByRole("complementary");
    await expect(
      hostQuoteCard.getByText(
        "You are the host of this stay and cannot request a booking for your own listing.",
      ),
    ).toBeVisible();
    await expect(
      hostQuoteCard.getByRole("button", { name: "Request to book" }),
    ).toHaveCount(0);
  });

  test("mobile 375px layout, tap targets, and network Retry recovery on booking submit and Trips refresh", async ({
    page,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const nextMonth = getUtcMonthOffset(1);
    const checkIn = `${nextMonth}-14`;
    const checkOut = `${nextMonth}-16`;

    const hostEmail = uniqueEmail(`e2e-mobile-book-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-mobile-book-guest-${tag}`);
    const password = "Password123!";
    const listingTitle = `Coastal Suite ${tag}`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Morgan Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestCtx = await createAccountContext(playwright.request, {
      fullName: "Riley Guest",
      email: guestEmail,
      password,
    });
    apiContextsToDispose.push(guestCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "San Diego",
      neighborhood: "La Jolla",
      fullAddress: `99 Private Ocean Blvd ${tag}`,
      checkInInstructions: `Side gate code ${tag}`,
      blockedRange: {
        start_date: `${nextMonth}-25`,
        end_date: `${nextMonth}-26`,
        reason: "Blocked",
      },
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/auth/login");
    await page.getByLabel("Email").fill(guestEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/$/);

    // Open listing detail at 375px, verify overflow & tap target, fail booking POST, then Retry.
    await page.goto(`/listings/${listingId}`);
    const quoteCard = page.getByRole("complementary");

    const quotePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${listingId}/quote`) &&
        res.url().includes(`check_out=${checkOut}`) &&
        res.request().method() === "GET",
    );
    await quoteCard.getByLabel("Check-in").fill(checkIn);
    await quoteCard.getByLabel("Check-out").fill(checkOut);
    expect((await quotePromise).status()).toBe(200);

    const requestButton = quoteCard.getByRole("button", {
      name: "Request to book",
    });
    const requestBox = await requestButton.boundingBox();
    expect(requestBox).not.toBeNull();
    expect(requestBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const listingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(listingOverflow).toBeLessThanOrEqual(0);

    await page.route("**/api/v1/bookings", async (route) => {
      if (route.request().method() === "POST") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await requestButton.click();
    const submitAlert = quoteCard.getByRole("alert");
    await expect(submitAlert).toBeVisible();
    await expect(submitAlert).toContainText("Unable to send booking request");

    const submitRetry = submitAlert.getByRole("button", { name: "Retry" });
    const submitRetryBox = await submitRetry.boundingBox();
    expect(submitRetryBox).not.toBeNull();
    expect(submitRetryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute("**/api/v1/bookings");
    const retryBookingPromise = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/v1/bookings") &&
        res.request().method() === "POST",
    );
    await submitRetry.click();
    expect((await retryBookingPromise).status()).toBe(201);

    // Check /trips/[id] at 375px.
    await expect(page).toHaveURL(/\/trips\/[0-9a-f-]+\?created=1$/);
    await expect(page.getByRole("main").getByRole("status")).toBeVisible();

    const detailOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(detailOverflow).toBeLessThanOrEqual(0);

    const backLink = page.getByRole("link", { name: "Back to Trips" });
    const backBox = await backLink.boundingBox();
    expect(backBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const refreshDetailBtn = page.getByRole("button", {
      name: "Refresh status",
    });
    const refreshDetailBox = await refreshDetailBtn.boundingBox();
    expect(refreshDetailBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    // Navigate to /trips at 375px, verify overflow & tap targets, fail refresh, and Retry.
    await backLink.click();
    await expect(page).toHaveURL(/\/trips$/);

    const tripsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(tripsOverflow).toBeLessThanOrEqual(0);

    const tripsRegion = page.getByRole("region", { name: "Your trips" });
    const refreshTripsBtn = tripsRegion.getByRole("button", {
      name: "Refresh",
    });
    const refreshTripsBox = await refreshTripsBtn.boundingBox();
    expect(refreshTripsBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const viewTripLink = tripsRegion
      .getByRole("article", { name: listingTitle })
      .getByRole("link", { name: "View trip" });
    const viewTripBox = await viewTripLink.boundingBox();
    expect(viewTripBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.route("**/api/v1/bookings/trips", async (route) => {
      await route.abort("failed");
    });

    await refreshTripsBtn.click();
    const tripsAlert = tripsRegion.getByRole("alert");
    await expect(tripsAlert).toBeVisible();
    await expect(tripsAlert).toContainText("Unable to load trips");

    const tripsRetryBtn = tripsAlert.getByRole("button", { name: "Retry" });
    const tripsRetryBox = await tripsRetryBtn.boundingBox();
    expect(tripsRetryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute("**/api/v1/bookings/trips");
    const retryTripsPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/bookings/trips") &&
        res.request().method() === "GET",
    );
    await tripsRetryBtn.click();
    expect((await retryTripsPromise).status()).toBe(200);
    await expect(tripsAlert).toBeHidden();
    await expect(
      tripsRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();
  });
});
