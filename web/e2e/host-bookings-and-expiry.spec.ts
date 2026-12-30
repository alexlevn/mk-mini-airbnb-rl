import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequest,
  type APIRequestContext,
  type BrowserContext,
  type Page,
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
  },
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Quiet architectural suite with bright study desk, full kitchen, and garden view.",
      property_type: "apartment",
      city: params.city,
      neighborhood: params.neighborhood,
      full_address: params.fullAddress,
      check_in_instructions: params.checkInInstructions,
      house_rules: "No smoking indoors.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "workspace"],
      nightly_price_cents: 16000,
      cleaning_fee_cents: 3000,
      min_nights: 2,
      cancellation_policy: "moderate",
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
        caption: "Living room",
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

  return listingId;
}

async function createPendingBooking(
  guestCtx: APIRequestContext,
  params: {
    listingId: string;
    checkIn: string;
    checkOut: string;
    guestsCount?: number;
    guestNote?: string;
  },
): Promise<string> {
  const res = await guestCtx.post("/api/v1/bookings", {
    data: {
      listing_id: params.listingId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests_count: params.guestsCount ?? 2,
      guest_note: params.guestNote ?? null,
    },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { booking: { id: string } };
  return body.booking.id;
}

async function signInViaUi(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/auth/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function waitForMailpitMessageMatching(
  request: APIRequestContext,
  recipientEmail: string,
  expectedSubstring: string,
): Promise<MailpitMessageDetail> {
  const targetEmail = recipientEmail.toLowerCase();
  let matchedDetail: MailpitMessageDetail | null = null;

  await expect
    .poll(
      async () => {
        const listRes = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages`,
        );
        if (!listRes.ok()) {
          return false;
        }
        const payload = (await listRes.json()) as MailpitMessagesResponse;
        const matched = (payload.messages ?? []).filter((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );

        for (const summary of matched) {
          const detailRes = await request.get(
            `${MAILPIT_API_BASE_URL}/api/v1/message/${summary.ID}`,
          );
          if (!detailRes.ok()) {
            continue;
          }
          const detail = (await detailRes.json()) as MailpitMessageDetail;
          const combined = `${detail.Subject}\n${detail.Text}\n${detail.HTML}`;
          if (combined.includes(expectedSubstring)) {
            matchedDetail = detail;
            return true;
          }
        }
        return false;
      },
      {
        timeout: 5_000,
        message: `Expected Mailpit email for ${targetEmail} containing "${expectedSubstring}"`,
      },
    )
    .toBe(true);

  if (!matchedDetail) {
    throw new Error(`No matched Mailpit message for ${targetEmail}`);
  }
  return matchedDetail;
}

test.describe("Host booking approvals, overlap auto-decline, address unlock, and expiry", () => {
  // Run serially and keep the global +25h maintenance expiry test last so it never expires sibling pending bookings.
  test.describe.configure({ mode: "serial" });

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

  test("AC-P0-5.1 / 5.2 / 5.3: confirms winning booking, auto-declines overlapping pending, sends Mailpit emails, unlocks address for confirmed guest only, and confirms adjacent [12, 14) stay", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const nextMonth = getUtcMonthOffset(1);
    const password = "Password123!";

    const hostEmail = uniqueEmail(`e2e-hb-host-${tag}`);
    const guestAEmail = uniqueEmail(`e2e-hb-guesta-${tag}`);
    const guestBEmail = uniqueEmail(`e2e-hb-guestb-${tag}`);
    const guestCEmail = uniqueEmail(`e2e-hb-guestc-${tag}`);

    const listingTitle = `Cedar Terrace ${tag}`;
    const secretAddress = `412 Cedar Terrace Apt ${tag}`;
    const secretInstructions = `Keypad code ${tag}-4410 on side entry.`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Nora Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestACtx = await createAccountContext(playwright.request, {
      fullName: "Aria Guest",
      email: guestAEmail,
      password,
    });
    apiContextsToDispose.push(guestACtx);

    const guestBCtx = await createAccountContext(playwright.request, {
      fullName: "Bruno Traveler",
      email: guestBEmail,
      password,
    });
    apiContextsToDispose.push(guestBCtx);

    const guestCCtx = await createAccountContext(playwright.request, {
      fullName: "Clara NextStay",
      email: guestCEmail,
      password,
    });
    apiContextsToDispose.push(guestCCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Portland",
      neighborhood: "Pearl District",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
    });

    const bookingAId = await createPendingBooking(guestACtx, {
      listingId,
      checkIn: `${nextMonth}-10`,
      checkOut: `${nextMonth}-12`,
      guestNote: "Excited for our Portland weekend!",
    });

    const bookingBId = await createPendingBooking(guestBCtx, {
      listingId,
      checkIn: `${nextMonth}-10`,
      checkOut: `${nextMonth}-12`,
      guestNote: "Hoping to stay for the same dates.",
    });

    // Host signs in on desktop UI and opens /host/bookings via SiteHeader Bookings link.
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInViaUi(page, hostEmail, password);

    const primaryNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    const hostHubLink = primaryNav.getByRole("link", { name: "Host Hub" });
    const bookingsLink = primaryNav.getByRole("link", { name: "Bookings" });
    await expect(bookingsLink).toBeVisible();

    await bookingsLink.click();
    await expect(page).toHaveURL(/\/host\/bookings$/);
    await expect(bookingsLink).toHaveAttribute("aria-current", "page");
    await expect(hostHubLink).not.toHaveAttribute("aria-current", "page");

    const cardA = page.getByRole("article", {
      name: `${listingTitle} — Aria Guest`,
    });
    const cardB = page.getByRole("article", {
      name: `${listingTitle} — Bruno Traveler`,
    });

    await expect(cardA).toBeVisible();
    await expect(cardB).toBeVisible();
    await expect(cardA.getByText("Overlapping pending dates")).toBeVisible();
    await expect(cardB.getByText("Overlapping pending dates")).toBeVisible();

    // Confirm Guest A's booking -> auto-declines Guest B.
    const confirmResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/host/bookings/${bookingAId}/confirm`) &&
        res.request().method() === "POST",
    );
    await cardA.getByRole("button", { name: "Confirm booking" }).click();
    expect((await confirmResponsePromise).status()).toBe(200);

    await expect(page.getByRole("main").getByRole("status")).toContainText(
      "Booking confirmed for Aria Guest. 1 overlapping pending request was automatically declined.",
    );

    await expect(cardA.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(cardA.getByText(/Confirmed .* UTC/)).toBeVisible();
    await expect(cardB.getByText("Declined", { exact: true })).toBeVisible();
    await expect(
      cardB.getByText(
        "Dates are no longer available because another booking was confirmed.",
      ),
    ).toBeVisible();

    // Verify Mailpit emails for winning Guest A (with unlocked address) and auto-declined Guest B.
    const guestAEmailMsg = await waitForMailpitMessageMatching(
      request,
      guestAEmail,
      secretAddress,
    );
    expect(guestAEmailMsg.Text).toContain(secretInstructions);

    await waitForMailpitMessageMatching(
      request,
      guestBEmail,
      "Dates are no longer available because another booking was confirmed.",
    );

    // Adjacent back-to-back stay [12, 14) succeeds for Guest C and Host confirms it (AC-P0-5.3).
    const bookingCId = await createPendingBooking(guestCCtx, {
      listingId,
      checkIn: `${nextMonth}-12`,
      checkOut: `${nextMonth}-14`,
      guestNote: "Checking in on the 12th.",
    });

    const refreshPromise = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/v1/host/bookings") &&
        res.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    expect((await refreshPromise).status()).toBe(200);

    const cardC = page.getByRole("article", {
      name: `${listingTitle} — Clara NextStay`,
    });
    await expect(cardC).toBeVisible();
    await expect(cardC.getByText("Overlapping pending dates")).toHaveCount(0);

    const confirmCPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/host/bookings/${bookingCId}/confirm`) &&
        res.request().method() === "POST",
    );
    await cardC.getByRole("button", { name: "Confirm booking" }).click();
    expect((await confirmCPromise).status()).toBe(200);
    await expect(cardC.getByText("Confirmed", { exact: true })).toBeVisible();

    // Guest A sees unlocked address and check-in instructions on /trips/[id] and /listings/[id].
    const guestABrowserCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    browserContextsToClose.push(guestABrowserCtx);
    const guestAPage = await guestABrowserCtx.newPage();

    await signInViaUi(guestAPage, guestAEmail, password);
    await guestAPage.goto(`/trips/${bookingAId}`);
    await expect(guestAPage.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(guestAPage.getByText(secretAddress)).toBeVisible();
    await expect(guestAPage.getByText(secretInstructions)).toBeVisible();

    await guestAPage.goto(`/listings/${listingId}`);
    await expect(
      guestAPage.getByRole("heading", { name: "Address & check-in details" }),
    ).toBeVisible();
    await expect(guestAPage.getByText(secretAddress)).toBeVisible();
    await expect(guestAPage.getByText(secretInstructions)).toBeVisible();

    // Guest B sees Declined status + reason and NEVER sees secret address or instructions.
    const guestBBrowserCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    browserContextsToClose.push(guestBBrowserCtx);
    const guestBPage = await guestBBrowserCtx.newPage();

    await signInViaUi(guestBPage, guestBEmail, password);
    await guestBPage.goto(`/trips/${bookingBId}`);
    await expect(guestBPage.getByText("Declined", { exact: true })).toBeVisible();
    await expect(
      guestBPage.getByText(
        "Dates are no longer available because another booking was confirmed.",
      ),
    ).toBeVisible();
    const guestBBody = await guestBPage.locator("body").innerText();
    expect(guestBBody).not.toContain(secretAddress);
    expect(guestBBody).not.toContain(secretInstructions);
  });

  test("mobile 375px layout, tap targets, network Retry recovery on /host/bookings, and unlocked /trips/[id]", async ({
    page,
    browser,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const nextMonth = getUtcMonthOffset(1);
    const password = "Password123!";

    const hostEmail = uniqueEmail(`e2e-hb-mob-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-hb-mob-guest-${tag}`);
    const listingTitle = `Harbor Cottage ${tag}`;
    const secretAddress = `505 Harbor Lane Unit ${tag}`;
    const secretInstructions = `Back door pin ${tag}-2026.`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Tessa Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestCtx = await createAccountContext(playwright.request, {
      fullName: "Milo Guest",
      email: guestEmail,
      password,
    });
    apiContextsToDispose.push(guestCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Boston",
      neighborhood: "Back Bay",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
    });

    const confirmedBookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${nextMonth}-08`,
      checkOut: `${nextMonth}-10`,
      guestNote: "Looking forward to Boston!",
    });
    const confirmRes = await hostCtx.post(
      `/api/v1/host/bookings/${confirmedBookingId}/confirm`,
    );
    expect(confirmRes.status()).toBe(200);

    await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${nextMonth}-14`,
      checkOut: `${nextMonth}-16`,
      guestNote: "Second trip request",
    });

    // Check /host/bookings at 375x812: overflow, tap targets, and network Retry recovery.
    await page.setViewportSize({ width: 375, height: 812 });
    await signInViaUi(page, hostEmail, password);
    await page.goto("/host/bookings");

    const hostOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(hostOverflow).toBeLessThanOrEqual(0);

    const region = page.getByRole("region", { name: "Host booking requests" });
    const refreshBtn = region.getByRole("button", { name: "Refresh" });
    const confirmBtn = region.getByRole("button", { name: "Confirm booking" });
    const declineBtn = region.getByRole("button", { name: "Decline" });

    for (const btn of [refreshBtn, confirmBtn, declineBtn]) {
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    }

    await page.route("**/api/v1/host/bookings*", async (route) => {
      if (route.request().method() === "GET") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await refreshBtn.click();
    const alertBanner = region.getByRole("alert");
    await expect(alertBanner).toBeVisible();
    await expect(alertBanner).toContainText("Unable to load booking requests");

    const retryBtn = alertBanner.getByRole("button", { name: "Retry" });
    const retryBox = await retryBtn.boundingBox();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute("**/api/v1/host/bookings*");
    const retryPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/host/bookings") &&
        res.request().method() === "GET",
    );
    await retryBtn.click();
    expect((await retryPromise).status()).toBe(200);
    await expect(alertBanner).toBeHidden();

    // Check confirmed /trips/[id] with unlocked address at 375x812.
    const guestMobileCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    browserContextsToClose.push(guestMobileCtx);
    const guestMobilePage = await guestMobileCtx.newPage();

    await signInViaUi(guestMobilePage, guestEmail, password);
    await guestMobilePage.goto(`/trips/${confirmedBookingId}`);
    await expect(
      guestMobilePage.getByText("Confirmed", { exact: true }),
    ).toBeVisible();
    await expect(guestMobilePage.getByText(secretAddress)).toBeVisible();
    await expect(guestMobilePage.getByText(secretInstructions)).toBeVisible();

    const tripOverflow = await guestMobilePage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(tripOverflow).toBeLessThanOrEqual(0);

    const backBox = await guestMobilePage
      .getByRole("link", { name: "Back to Trips" })
      .boundingBox();
    expect(backBox?.height ?? 0).toBeGreaterThanOrEqual(40);
  });

  test("AC-P0-5.6 / decline / 409 conflict: Host hub shows pending count, manual decline sends Mailpit reason, stale confirm handles 409 conflict and 25h maintenance expiry", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const nextMonth = getUtcMonthOffset(1);
    const password = "Password123!";

    const hostEmail = uniqueEmail(`e2e-hb-dec-host-${tag}`);
    const guestDEmail = uniqueEmail(`e2e-hb-guestd-${tag}`);
    const guestEEmail = uniqueEmail(`e2e-hb-gueste-${tag}`);
    const guestF1Email = uniqueEmail(`e2e-hb-guestf1-${tag}`);
    const guestF2Email = uniqueEmail(`e2e-hb-guestf2-${tag}`);

    const listingTitle = `Maple Studio ${tag}`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Owen Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestDCtx = await createAccountContext(playwright.request, {
      fullName: "Devon Guest",
      email: guestDEmail,
      password,
    });
    apiContextsToDispose.push(guestDCtx);

    const guestECtx = await createAccountContext(playwright.request, {
      fullName: "Elena Guest",
      email: guestEEmail,
      password,
    });
    apiContextsToDispose.push(guestECtx);

    const guestF1Ctx = await createAccountContext(playwright.request, {
      fullName: "Felix First",
      email: guestF1Email,
      password,
    });
    apiContextsToDispose.push(guestF1Ctx);

    const guestF2Ctx = await createAccountContext(playwright.request, {
      fullName: "Fiona Second",
      email: guestF2Email,
      password,
    });
    apiContextsToDispose.push(guestF2Ctx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Denver",
      neighborhood: "LoHi",
      fullAddress: `88 Maple Way Unit ${tag}`,
      checkInInstructions: `Front porch lockbox ${tag}`,
    });

    await createPendingBooking(guestDCtx, {
      listingId,
      checkIn: `${nextMonth}-05`,
      checkOut: `${nextMonth}-07`,
    });
    await createPendingBooking(guestECtx, {
      listingId,
      checkIn: `${nextMonth}-15`,
      checkOut: `${nextMonth}-17`,
    });
    const bookingF1Id = await createPendingBooking(guestF1Ctx, {
      listingId,
      checkIn: `${nextMonth}-21`,
      checkOut: `${nextMonth}-23`,
    });
    await createPendingBooking(guestF2Ctx, {
      listingId,
      checkIn: `${nextMonth}-21`,
      checkOut: `${nextMonth}-23`,
    });

    // Host opens /host, sees real pending count (4), and follows link to /host/bookings.
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInViaUi(page, hostEmail, password);
    await page.goto("/host");
    await expect(
      page.getByText("4 pending requests awaiting your response."),
    ).toBeVisible();
    await page.getByRole("link", { name: "Review booking requests" }).click();
    await expect(page).toHaveURL(/\/host\/bookings$/);

    // Manual decline for Guest D with custom reason.
    const cardD = page.getByRole("article", {
      name: `${listingTitle} — Devon Guest`,
    });
    await cardD.getByRole("button", { name: "Decline" }).click();
    await cardD
      .getByLabel("Reason for declining (optional)")
      .fill("Maintenance planned");

    const declinePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/decline") && res.request().method() === "POST",
    );
    await cardD.getByRole("button", { name: "Confirm decline" }).click();
    expect((await declinePromise).status()).toBe(200);

    await expect(page.getByRole("main").getByRole("status")).toContainText(
      "Booking request from Devon Guest was declined.",
    );
    await expect(cardD.getByText("Declined", { exact: true })).toBeVisible();
    await expect(cardD.getByText("Maintenance planned")).toBeVisible();

    await waitForMailpitMessageMatching(
      request,
      guestDEmail,
      "Maintenance planned",
    );

    // Simulate another tab confirming Felix First while Host still has Fiona Second open as pending -> 409 BOOKING_CONFLICT.
    const apiConfirmF1 = await hostCtx.post(
      `/api/v1/host/bookings/${bookingF1Id}/confirm`,
    );
    expect(apiConfirmF1.status()).toBe(200);

    const cardF2 = page.getByRole("article", {
      name: `${listingTitle} — Fiona Second`,
    });
    const conflictPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/confirm") && res.request().method() === "POST",
    );
    await cardF2.getByRole("button", { name: "Confirm booking" }).click();
    expect((await conflictPromise).status()).toBe(409);

    const mainAlert = page.getByRole("main").getByRole("alert");
    await expect(mainAlert).toBeVisible();
    await expect(mainAlert).toContainText("Booking conflict");
    await expect(cardF2.getByText("Declined", { exact: true })).toBeVisible();

    // Trigger maintenance expiry +25 hours scoped to this listing so sibling parallel specs are unaffected (AC-P0-5.6).
    const futureNow = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();
    const maintRes = await request.post(
      `${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`,
      {
        data: { now: futureNow, listing_id: listingId },
      },
    );
    expect(maintRes.status()).toBe(200);
    const maintJson = (await maintRes.json()) as {
      expired_count: number;
      completed_count: number;
    };
    expect(maintJson.expired_count).toBeGreaterThanOrEqual(1);
    expect(maintJson.completed_count).toBe(0);

    await waitForMailpitMessageMatching(request, guestEEmail, "expired");

    // Clicking Confirm booking on Elena's stale pending card returns 409 BOOKING_EXPIRED and updates card to Expired.
    const cardE = page.getByRole("article", {
      name: `${listingTitle} — Elena Guest`,
    });
    const expiredPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/confirm") && res.request().method() === "POST",
    );
    await cardE.getByRole("button", { name: "Confirm booking" }).click();
    expect((await expiredPromise).status()).toBe(409);

    await expect(mainAlert).toBeVisible();
    await expect(mainAlert).toContainText("Booking request expired");
    await expect(cardE.getByText("Expired", { exact: true })).toBeVisible();
  });
});
