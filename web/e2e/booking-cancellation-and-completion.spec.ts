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

type CancellationPolicy = "flexible" | "moderate" | "strict";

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
    cancellationPolicy?: CancellationPolicy;
  },
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Sunlit architectural home with quiet workspace, stocked kitchen, and private patio.",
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
      nightly_price_cents: 15000,
      cleaning_fee_cents: 3000,
      min_nights: 2,
      cancellation_policy: params.cancellationPolicy ?? "moderate",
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

async function confirmBookingAsHost(
  hostCtx: APIRequestContext,
  bookingId: string,
): Promise<void> {
  const res = await hostCtx.post(`/api/v1/host/bookings/${bookingId}/confirm`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { booking: { status: string } };
  expect(body.booking.status).toBe("confirmed");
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

test.describe("Booking status groups, guest & host cancellation, calendar release, and stay completion", () => {
  // Run serially so maintenance completion tests stay deterministic on the shared local test DB.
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

  test("AC-P0-6.1: Guest previews and cancels a pending booking with $0 free cancellation, updates /trips group tabs, and notifies Host via Mailpit", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const stayMonth = getUtcMonthOffset(2);
    const password = "Password123!";
    const hostEmail = uniqueEmail(`e2e-p09-s1-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p09-s1-guest-${tag}`);
    const listingTitle = `Pine Loft ${tag}`;
    const cancelReason = "Flight schedule moved to next month.";

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Hannah Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestCtx = await createAccountContext(playwright.request, {
      fullName: "Liam Guest",
      email: guestEmail,
      password,
    });
    apiContextsToDispose.push(guestCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Seattle",
      neighborhood: "Ballard",
      fullAddress: `101 Pine Way Unit ${tag}`,
      checkInInstructions: `Door code ${tag}-1101`,
      cancellationPolicy: "strict",
    });

    const bookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Looking forward to staying in Ballard.",
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await signInViaUi(page, guestEmail, password);
    await page.goto("/trips");

    const filterGroup = page.getByRole("group", { name: "Filter trips" });
    const pendingTab = filterGroup.getByRole("button", {
      name: /^Pending\s*1$/,
    });
    await expect(pendingTab).toBeVisible();
    await pendingTab.click();
    await expect(pendingTab).toHaveAttribute("aria-pressed", "true");

    const tripCard = page.getByRole("article", { name: listingTitle });
    await expect(tripCard).toBeVisible();
    await expect(
      tripCard.getByText("Pending approval", { exact: true }),
    ).toBeVisible();

    await tripCard.getByRole("link", { name: "View trip" }).click();
    await expect(page).toHaveURL(new RegExp(`/trips/${bookingId}$`));

    const previewPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/bookings/${bookingId}/cancel-preview`) &&
        res.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Cancel booking" }).click();
    expect((await previewPromise).status()).toBe(200);

    await expect(
      page.getByRole("heading", { name: "Confirm cancellation" }),
    ).toBeVisible();
    await expect(
      page.getByText("Free cancellation", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("$0 reference fee", { exact: true }),
    ).toBeVisible();

    await page.getByLabel("Cancellation reason (optional)").fill(cancelReason);

    const cancelPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/bookings/${bookingId}/cancel`) &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    expect((await cancelPromise).status()).toBe(200);

    const statusBanner = page.getByRole("main").getByRole("status");
    await expect(statusBanner).toContainText("Booking cancelled.");
    await expect(statusBanner).toContainText("Free cancellation");

    await expect(
      page.getByText("Cancelled by guest", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Cancelled .* UTC/)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Cancellation outcome" }),
    ).toBeVisible();
    await expect(
      page.getByText("Free cancellation · $0", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(cancelReason)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Cancel booking" }),
    ).toHaveCount(0);

    await page.getByRole("link", { name: "Back to Trips" }).click();
    await expect(page).toHaveURL(/\/trips$/);

    const updatedFilterGroup = page.getByRole("group", {
      name: "Filter trips",
    });
    await expect(
      updatedFilterGroup.getByRole("button", { name: /^Pending\s*0$/ }),
    ).toBeVisible();
    const cancelledTab = updatedFilterGroup.getByRole("button", {
      name: /^Cancelled\s*1$/,
    });
    await expect(cancelledTab).toBeVisible();
    await cancelledTab.click();

    const cancelledCard = page.getByRole("article", { name: listingTitle });
    await expect(cancelledCard).toBeVisible();
    await expect(
      cancelledCard.getByText("Cancelled by guest", { exact: true }),
    ).toBeVisible();

    const hostMail = await waitForMailpitMessageMatching(
      request,
      hostEmail,
      cancelReason,
    );
    expect(hostMail.Subject).toContain(listingTitle);
    expect(hostMail.Text).toContain("Free cancellation ($0)");
  });

  test("AC-P0-6.2 / AC-P0-6.3: Guest cancels a confirmed moderate booking, re-hides address, releases [10, 12), and Guest B rebooks and gets confirmed", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const stayMonth = getUtcMonthOffset(2);
    const password = "Password123!";
    const hostEmail = uniqueEmail(`e2e-p09-s2-host-${tag}`);
    const guestAEmail = uniqueEmail(`e2e-p09-s2-guesta-${tag}`);
    const guestBEmail = uniqueEmail(`e2e-p09-s2-guestb-${tag}`);
    const listingTitle = `Harbor Suite ${tag}`;
    const secretAddress = `220 Harbor Walk Apt ${tag}`;
    const secretInstructions = `Side gate keypad ${tag}-5522.`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Nora Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestACtx = await createAccountContext(playwright.request, {
      fullName: "Maya FirstGuest",
      email: guestAEmail,
      password,
    });
    apiContextsToDispose.push(guestACtx);

    const guestBCtx = await createAccountContext(playwright.request, {
      fullName: "Theo NextGuest",
      email: guestBEmail,
      password,
    });
    apiContextsToDispose.push(guestBCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "San Diego",
      neighborhood: "La Jolla",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
      cancellationPolicy: "moderate",
    });

    const bookingAId = await createPendingBooking(guestACtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Excited for our coastal weekend.",
    });
    await confirmBookingAsHost(hostCtx, bookingAId);

    await page.setViewportSize({ width: 1280, height: 900 });
    await signInViaUi(page, guestAEmail, password);
    await page.goto(`/trips/${bookingAId}`);

    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(page.getByText(secretAddress)).toBeVisible();
    await expect(page.getByText(secretInstructions)).toBeVisible();

    const previewPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/bookings/${bookingAId}/cancel-preview`) &&
        res.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Cancel booking" }).click();
    expect((await previewPromise).status()).toBe(200);

    await expect(
      page.getByRole("heading", { name: "Confirm cancellation" }),
    ).toBeVisible();
    await expect(
      page.getByText("Free cancellation", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("$0 reference fee", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/Locked-in policy:\s*Moderate/i),
    ).toBeVisible();
    await expect(
      page.getByText(/Free cancellation before .* UTC/),
    ).toBeVisible();

    const cancelPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/bookings/${bookingAId}/cancel`) &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    expect((await cancelPromise).status()).toBe(200);

    await expect(page.getByRole("main").getByRole("status")).toContainText(
      "Booking cancelled.",
    );
    await expect(
      page.getByText("Cancelled by guest", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Address & check-in privacy" }),
    ).toBeVisible();

    const tripBodyText = await page.locator("body").innerText();
    expect(tripBodyText).not.toContain(secretAddress);
    expect(tripBodyText).not.toContain(secretInstructions);

    // Listing detail also hides private address once Guest A has no confirmed/completed stay.
    await page.goto(`/listings/${listingId}`);
    const listingBodyText = await page.locator("body").innerText();
    expect(listingBodyText).not.toContain(secretAddress);
    expect(listingBodyText).not.toContain(secretInstructions);

    const hostMail = await waitForMailpitMessageMatching(
      request,
      hostEmail,
      listingTitle,
    );
    expect(hostMail.Subject).toContain("Booking cancelled by guest");
    expect(hostMail.Text).toContain("Free cancellation ($0)");

    // Dates [10, 12) are released immediately so Guest B can book and Host can confirm them.
    const bookingBId = await createPendingBooking(guestBCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Booking the newly available dates.",
    });
    await confirmBookingAsHost(hostCtx, bookingBId);
  });

  test("AC-P0-6.3: Host cancels a confirmed booking on mobile 375px with mandatory reason, network Retry recovery, Mailpit email, and calendar release for Guest C", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const stayMonth = getUtcMonthOffset(2);
    const password = "Password123!";
    const hostEmail = uniqueEmail(`e2e-p09-s3-host-${tag}`);
    const guestAEmail = uniqueEmail(`e2e-p09-s3-guesta-${tag}`);
    const guestCEmail = uniqueEmail(`e2e-p09-s3-guestc-${tag}`);
    const listingTitle = `Maple Loft ${tag}`;
    const hostCancelReason =
      "Urgent plumbing repair required before check-in dates.";

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Owen Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestACtx = await createAccountContext(playwright.request, {
      fullName: "Sora GuestA",
      email: guestAEmail,
      password,
    });
    apiContextsToDispose.push(guestACtx);

    const guestCCtx = await createAccountContext(playwright.request, {
      fullName: "Caleb GuestC",
      email: guestCEmail,
      password,
    });
    apiContextsToDispose.push(guestCCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Austin",
      neighborhood: "East Austin",
      fullAddress: `708 Maple Ave Unit ${tag}`,
      checkInInstructions: `Front lockbox ${tag}-3300`,
      cancellationPolicy: "flexible",
    });

    const bookingAId = await createPendingBooking(guestACtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Arriving early evening.",
    });
    await confirmBookingAsHost(hostCtx, bookingAId);

    await page.setViewportSize({ width: 375, height: 812 });
    await signInViaUi(page, hostEmail, password);
    await page.goto("/host/bookings");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const filterGroup = page.getByRole("group", {
      name: "Filter booking requests",
    });
    const upcomingTab = filterGroup.getByRole("button", {
      name: /^Upcoming\s*1$/,
    });
    await expect(upcomingTab).toBeVisible();
    await upcomingTab.click();
    await expect(upcomingTab).toHaveAttribute("aria-pressed", "true");

    const cardA = page.getByRole("article", {
      name: `${listingTitle} — Sora GuestA`,
    });
    await expect(cardA).toBeVisible();

    const cancelBookingBtn = cardA.getByRole("button", {
      name: "Cancel booking",
    });
    const cancelBtnBox = await cancelBookingBtn.boundingBox();
    expect(cancelBtnBox).not.toBeNull();
    expect(cancelBtnBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await cancelBookingBtn.click();
    await expect(
      cardA.getByRole("heading", { name: "Cancel confirmed booking" }),
    ).toBeVisible();

    const composerOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(composerOverflow).toBeLessThanOrEqual(0);

    // Submitting empty or whitespace-only reason must be blocked inline before any POST call.
    let cancelPostAttempts = 0;
    let failedOnce = false;
    await page.route(
      `**/api/v1/host/bookings/${bookingAId}/cancel`,
      async (route) => {
        if (route.request().method() === "POST") {
          cancelPostAttempts += 1;
          if (!failedOnce) {
            failedOnce = true;
            await route.abort("failed");
            return;
          }
        }
        await route.continue();
      },
    );

    const reasonField = cardA.getByLabel("Cancellation reason (required)");
    await cardA.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(cardA.getByRole("alert")).toContainText(
      "Please provide a reason for cancelling this confirmed booking.",
    );

    await reasonField.fill("   ");
    await cardA.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(cardA.getByRole("alert")).toContainText(
      "Please provide a reason for cancelling this confirmed booking.",
    );
    expect(cancelPostAttempts).toBe(0);

    // Fill a valid reason; the first POST aborts to verify Retry recovery, then Retry succeeds.
    await reasonField.fill(hostCancelReason);

    await cardA.getByRole("button", { name: "Confirm cancellation" }).click();

    const alertBanner = page.getByRole("main").getByRole("alert");
    await expect(alertBanner).toBeVisible();
    await expect(alertBanner).toContainText("Unable to cancel booking");

    const retryBtn = alertBanner.getByRole("button", { name: "Retry" });
    const retryBox = await retryBtn.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const cancelSuccessPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/host/bookings/${bookingAId}/cancel`) &&
        res.request().method() === "POST",
    );
    await retryBtn.click();
    expect((await cancelSuccessPromise).status()).toBe(200);
    await page.unroute(`**/api/v1/host/bookings/${bookingAId}/cancel`);

    await expect(page.getByRole("main").getByRole("status")).toContainText(
      "Confirmed booking for Sora GuestA was cancelled and those dates are now available.",
    );

    await expect(
      filterGroup.getByRole("button", { name: /^Upcoming\s*0$/ }),
    ).toBeVisible();
    const cancelledTab = filterGroup.getByRole("button", {
      name: /^Cancelled\s*1$/,
    });
    await expect(cancelledTab).toBeVisible();
    await cancelledTab.click();

    const cancelledCard = page.getByRole("article", {
      name: `${listingTitle} — Sora GuestA`,
    });
    await expect(cancelledCard).toBeVisible();
    await expect(
      cancelledCard.getByText("Cancelled by host", { exact: true }),
    ).toBeVisible();
    await expect(cancelledCard.getByText(/Cancelled .* UTC/)).toBeVisible();
    await expect(cancelledCard.getByText(hostCancelReason)).toBeVisible();

    const guestMail = await waitForMailpitMessageMatching(
      request,
      guestAEmail,
      hostCancelReason,
    );
    expect(guestMail.Subject).toContain(listingTitle);

    // Dates [10, 12) are immediately bookable again for Guest C and confirmable by Host.
    const bookingCId = await createPendingBooking(guestCCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Booking after host cancellation.",
    });
    await confirmBookingAsHost(hostCtx, bookingCId);
  });

  test("AC-P0-6.4: Stay transitions to completed after check_out UTC via run-maintenance (scoped by listing_id), sends completion email, moves to Completed tab, and blocks cancellation on UI & API", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const stayMonth = getUtcMonthOffset(2);
    const password = "Password123!";
    const hostEmail = uniqueEmail(`e2e-p09-s4-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p09-s4-guest-${tag}`);
    const listingTitle = `Birch Cabin ${tag}`;
    const secretAddress = `915 Birch Ridge Rd ${tag}`;
    const secretInstructions = `Cabin lockbox ${tag}-8890.`;

    const hostCtx = await createAccountContext(playwright.request, {
      fullName: "Clara Host",
      email: hostEmail,
      password,
      switchToHost: true,
    });
    apiContextsToDispose.push(hostCtx);

    const guestCtx = await createAccountContext(playwright.request, {
      fullName: "Ethan Guest",
      email: guestEmail,
      password,
    });
    apiContextsToDispose.push(guestCtx);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Denver",
      neighborhood: "Wash Park",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
      cancellationPolicy: "moderate",
    });

    const bookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Excited for our mountain trip.",
    });
    await confirmBookingAsHost(hostCtx, bookingId);

    // Run maintenance at check_out + 1 day UTC, scoped strictly to this listing_id.
    const afterCheckoutIso = `${stayMonth}-13T00:00:00.000Z`;
    const maintRes = await request.post(
      `${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`,
      {
        data: { now: afterCheckoutIso, listing_id: listingId },
      },
    );
    expect(maintRes.status()).toBe(200);
    const maintBody = (await maintRes.json()) as {
      expired_count: number;
      completed_count: number;
    };
    expect(maintBody.expired_count).toBe(0);
    expect(maintBody.completed_count).toBe(1);

    const completedMail = await waitForMailpitMessageMatching(
      request,
      guestEmail,
      "marked as completed",
    );
    expect(completedMail.Subject).toContain(listingTitle);

    // Guest sees Completed tab on /trips and no Cancel booking action on /trips/[id].
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInViaUi(page, guestEmail, password);
    await page.goto("/trips");

    const guestFilterGroup = page.getByRole("group", { name: "Filter trips" });
    const guestCompletedTab = guestFilterGroup.getByRole("button", {
      name: /^Completed\s*1$/,
    });
    await expect(guestCompletedTab).toBeVisible();
    await guestCompletedTab.click();

    const guestCompletedCard = page.getByRole("article", {
      name: listingTitle,
    });
    await expect(guestCompletedCard).toBeVisible();
    await expect(
      guestCompletedCard.getByText("Completed", { exact: true }),
    ).toBeVisible();

    await guestCompletedCard.getByRole("link", { name: "View trip" }).click();
    await expect(page).toHaveURL(new RegExp(`/trips/${bookingId}$`));
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
    await expect(page.getByText(secretAddress)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Cancel booking" }),
    ).toHaveCount(0);

    // Host sees Completed tab on /host/bookings and no Cancel booking action.
    const hostBrowserCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await signInViaUi(hostPage, hostEmail, password);
    await hostPage.goto("/host/bookings");

    const hostFilterGroup = hostPage.getByRole("group", {
      name: "Filter booking requests",
    });
    const hostCompletedTab = hostFilterGroup.getByRole("button", {
      name: /^Completed\s*1$/,
    });
    await expect(hostCompletedTab).toBeVisible();
    await hostCompletedTab.click();

    const hostCompletedCard = hostPage.getByRole("article", {
      name: `${listingTitle} — Ethan Guest`,
    });
    await expect(hostCompletedCard).toBeVisible();
    await expect(
      hostCompletedCard.getByText("Completed", { exact: true }),
    ).toBeVisible();
    await expect(
      hostCompletedCard.getByRole("button", { name: "Cancel booking" }),
    ).toHaveCount(0);

    // API also rejects cancellation attempts on completed stays for both Guest and Host (409 BOOKING_INVALID_STATE).
    const guestCancelRes = await guestCtx.post(
      `/api/v1/bookings/${bookingId}/cancel`,
      {
        data: { cancel_reason: "Late guest cancellation attempt." },
      },
    );
    expect(guestCancelRes.status()).toBe(409);
    const guestCancelErr = (await guestCancelRes.json()) as {
      error: { code: string };
    };
    expect(guestCancelErr.error.code).toBe("BOOKING_INVALID_STATE");

    const hostCancelRes = await hostCtx.post(
      `/api/v1/host/bookings/${bookingId}/cancel`,
      {
        data: { cancel_reason: "Late host cancellation attempt." },
      },
    );
    expect(hostCancelRes.status()).toBe(409);
    const hostCancelErr = (await hostCancelRes.json()) as {
      error: { code: string };
    };
    expect(hostCancelErr.error.code).toBe("BOOKING_INVALID_STATE");
  });
});
