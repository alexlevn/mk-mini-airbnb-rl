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
const MAILPIT_LIST_LIMIT = 500;
const MAILPIT_POLL_TIMEOUT_MS = 5_000;
const POLL_SYNC_TIMEOUT_MS = 8_000;
const TAG_UUID_LENGTH = 8;
const STAY_MONTH_OFFSET = 6;
const DEFAULT_NIGHTLY_PRICE_CENTS = 16_000;
const DEFAULT_CLEANING_FEE_CENTS = 3_000;
const DEFAULT_MIN_NIGHTS = 2;
const DEFAULT_MAX_GUESTS = 4;
const DESKTOP_VIEWPORT = { width: 1280, height: 800 } as const;
const MOBILE_VIEWPORT = { width: 375, height: 812 } as const;
const TEST_PASSWORD = "Password123!";

// Match Vietnamese diacritic letters after NFC normalization without flagging typography symbols like × (U+00D7).
const VIETNAMESE_DIACRITICS_RE =
  /[ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúýĂăĐđĨĩŨũƠơƯư\u1EA0-\u1EF9]/u;
// Allow product name Mini-airbnb / mini-airbnb / mini_airbnb while rejecting standalone Airbnb branding.
const STANDALONE_AIRBNB_RE = /(?<!mini[-_])\bairbnb\b/i;

// Minimal valid 1x1 PNG buffer so E2E stays free of committed binary fixtures.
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

interface ResponsiveSeedFixtures {
  hostEmail: string;
  guestEmail: string;
  listingId: string;
  bookingId: string;
}

function uniqueTag(): string {
  return randomUUID().slice(0, TAG_UUID_LENGTH);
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
  trackedContexts: APIRequestContext[],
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
  // Track immediately so afterEach always disposes the context even if setup fails.
  trackedContexts.push(ctx);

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
    cancellationPolicy?: "flexible" | "moderate" | "strict";
  },
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Bright modern stay with dedicated workspace, full kitchen, and quiet balcony.",
      property_type: "apartment",
      city: params.city,
      neighborhood: params.neighborhood,
      full_address: params.fullAddress,
      check_in_instructions: params.checkInInstructions,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: DEFAULT_MAX_GUESTS,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "workspace"],
      nightly_price_cents: DEFAULT_NIGHTLY_PRICE_CENTS,
      cleaning_fee_cents: DEFAULT_CLEANING_FEE_CENTS,
      min_nights: DEFAULT_MIN_NIGHTS,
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

  return listingId;
}

async function createConfirmedBooking(
  hostCtx: APIRequestContext,
  guestCtx: APIRequestContext,
  params: {
    listingId: string;
    checkIn: string;
    checkOut: string;
    guestNote?: string;
  },
): Promise<string> {
  const bookingRes = await guestCtx.post("/api/v1/bookings", {
    data: {
      listing_id: params.listingId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests_count: 2,
      guest_note: params.guestNote ?? "Looking forward to our stay.",
    },
  });
  expect(bookingRes.status()).toBe(201);
  const created = (await bookingRes.json()) as { booking: { id: string } };
  const bookingId = created.booking.id;

  const confirmRes = await hostCtx.post(
    `/api/v1/host/bookings/${bookingId}/confirm`,
  );
  expect(confirmRes.status()).toBe(200);
  const confirmed = (await confirmRes.json()) as {
    booking: { status: string };
  };
  expect(confirmed.booking.status).toBe("confirmed");

  return bookingId;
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
        // Request a high limit so concurrent E2E specs cannot push this email off page 1.
        const listRes = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages?limit=${MAILPIT_LIST_LIMIT}`,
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
        timeout: MAILPIT_POLL_TIMEOUT_MS,
        message: `Expected Mailpit email for ${targetEmail} containing "${expectedSubstring}"`,
      },
    )
    .toBe(true);

  if (!matchedDetail) {
    throw new Error(`No matched Mailpit message for ${targetEmail}`);
  }
  return matchedDetail;
}

async function seedResponsiveAuditFixtures(
  apiRequest: APIRequest,
  request: APIRequestContext,
  trackedContexts: APIRequestContext[],
  prefix: string,
): Promise<ResponsiveSeedFixtures> {
  const tag = uniqueTag();
  const stayMonth = getUtcMonthOffset(STAY_MONTH_OFFSET);
  const hostEmail = uniqueEmail(`${prefix}-host-${tag}`);
  const guestEmail = uniqueEmail(`${prefix}-guest-${tag}`);

  const [hostCtx, guestCtx] = await Promise.all([
    createAccountContext(apiRequest, trackedContexts, {
      fullName: `Elena Host ${tag}`,
      email: hostEmail,
      password: TEST_PASSWORD,
      switchToHost: true,
    }),
    createAccountContext(apiRequest, trackedContexts, {
      fullName: `Marcus Guest ${tag}`,
      email: guestEmail,
      password: TEST_PASSWORD,
    }),
  ]);

  const listingId = await seedPublishedListing(hostCtx, {
    title: `Sunlit Terrace Loft ${tag}`,
    city: "Austin",
    neighborhood: "South Congress",
    fullAddress: `712 Congress Ave Apt ${tag}`,
    checkInInstructions: `Front keypad ${tag}-8810`,
  });

  // Seed active booking, completed+reviewed booking, favorite, and conversation so every route renders real data.
  const [bookingId, completedBookingId, favRes, convRes] = await Promise.all([
    createConfirmedBooking(hostCtx, guestCtx, {
      listingId,
      checkIn: `${stayMonth}-14`,
      checkOut: `${stayMonth}-16`,
    }),
    createConfirmedBooking(hostCtx, guestCtx, {
      listingId,
      checkIn: `${stayMonth}-03`,
      checkOut: `${stayMonth}-05`,
    }),
    guestCtx.put(`/api/v1/favorites/${listingId}`),
    guestCtx.post("/api/v1/conversations", {
      data: { listing_id: listingId },
    }),
  ]);
  expect(favRes.status()).toBe(200);
  expect(convRes.status()).toBe(201);
  const convBody = (await convRes.json()) as { conversation: { id: string } };

  const [maintenanceRes, msgRes] = await Promise.all([
    request.post(`${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`, {
      data: {
        now: `${stayMonth}-06T00:00:00.000Z`,
        listing_id: listingId,
      },
    }),
    guestCtx.post(
      `/api/v1/conversations/${convBody.conversation.id}/messages`,
      {
        data: { body: `Hello from responsive audit ${tag}` },
      },
    ),
  ]);
  expect(maintenanceRes.status()).toBe(200);
  expect(msgRes.status()).toBe(201);

  const reviewRes = await guestCtx.post(
    `/api/v1/bookings/${completedBookingId}/review`,
    {
      data: {
        rating: 5,
        comment: `Spotless rooms and smooth self check-in during ${tag}.`,
      },
    },
  );
  expect(reviewRes.status()).toBe(201);

  return { hostEmail, guestEmail, listingId, bookingId };
}

async function auditRouteResponsiveAndNfr(
  page: Page,
  routePath: string,
  pageErrors: string[],
): Promise<void> {
  // Wait for full load so stylesheets and images settle before measuring scrollWidth.
  const response = await page.goto(routePath, { waitUntil: "load" });
  expect(
    response?.status(),
    `Expected 200 status for ${routePath}`,
  ).toBe(200);
  // Confirm no silent auth/mode redirect masked the target route with another 200 page.
  expect(
    new URL(page.url()).pathname,
    `Expected ${routePath} to stay on target pathname`,
  ).toBe(routePath);
  await expect(page.getByRole("main")).toBeVisible();

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyText: document.body.innerText.normalize("NFC"),
  }));

  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${routePath}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
  expect(
    VIETNAMESE_DIACRITICS_RE.test(metrics.bodyText),
    `Unexpected Vietnamese diacritic text rendered on ${routePath}`,
  ).toBe(false);
  expect(
    STANDALONE_AIRBNB_RE.test(metrics.bodyText),
    `Unexpected standalone Airbnb brand rendered on ${routePath}`,
  ).toBe(false);
  expect(
    pageErrors,
    `Runtime pageerror encountered on ${routePath}`,
  ).toEqual([]);
}

async function runFullRouteResponsiveAudit(params: {
  page: Page;
  browser: {
    newContext: (options: {
      viewport: { width: number; height: number };
    }) => Promise<BrowserContext>;
  };
  apiRequest: APIRequest;
  request: APIRequestContext;
  trackedApiContexts: APIRequestContext[];
  trackedBrowserContexts: BrowserContext[];
  viewport: { width: number; height: number };
  prefix: string;
}): Promise<void> {
  const fixtures = await seedResponsiveAuditFixtures(
    params.apiRequest,
    params.request,
    params.trackedApiContexts,
    params.prefix,
  );

  const guestErrors: string[] = [];
  params.page.on("pageerror", (error) => {
    guestErrors.push(error.message);
  });
  await params.page.setViewportSize(params.viewport);

  for (const publicRoute of [
    "/",
    "/auth/login",
    `/listings/${fixtures.listingId}`,
  ]) {
    await auditRouteResponsiveAndNfr(params.page, publicRoute, guestErrors);
  }

  const hostBrowserCtx = await params.browser.newContext({
    viewport: params.viewport,
  });
  params.trackedBrowserContexts.push(hostBrowserCtx);
  const hostPage = await hostBrowserCtx.newPage();
  const hostErrors: string[] = [];
  hostPage.on("pageerror", (error) => {
    hostErrors.push(error.message);
  });

  await Promise.all([
    signInViaUi(params.page, fixtures.guestEmail, TEST_PASSWORD),
    signInViaUi(hostPage, fixtures.hostEmail, TEST_PASSWORD),
  ]);

  for (const guestRoute of [
    "/trips",
    `/trips/${fixtures.bookingId}`,
    "/wishlist",
    "/inbox",
    "/notifications",
    "/profile",
  ]) {
    await auditRouteResponsiveAndNfr(params.page, guestRoute, guestErrors);
  }

  for (const hostRoute of [
    "/host",
    "/host/bookings",
    "/host/reviews",
    `/host/listings/${fixtures.listingId}/calendar`,
  ]) {
    await auditRouteResponsiveAndNfr(hostPage, hostRoute, hostErrors);
  }
}

test.describe("P0 Flows 4–6 Regression, Responsive 1280/375 Audit, and Offline Retry", () => {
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

  test("Flow 4 (AC-P0-7.1, AC-P0-7.2): Guest messages Host from Listing Detail, Host opens unread notification to reply, Mailpit verified, and Guest mode switches keep thread intact", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const hostName = `Claire Host ${tag}`;
    const guestName = `Devon Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p13-f4-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p13-f4-guest-${tag}`);
    const outsiderEmail = uniqueEmail(`e2e-p13-f4-outsider-${tag}`);
    const listingTitle = `Bayside Garden Suite ${tag}`;
    const guestMessage = `Hi ${hostName}, can we check in right at 3 PM? (${tag})`;
    const hostReply = `Sure thing ${guestName}, 3 PM check-in is all set! (${tag})`;

    const [hostCtx, , outsiderCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: hostName,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: guestName,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Outsider ${tag}`,
        email: outsiderEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Seattle",
      neighborhood: "Queen Anne",
      fullAddress: `805 Mercer St Unit ${tag}`,
      checkInInstructions: `Keypad ${tag}-3001`,
    });

    const hostBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await Promise.all([
      signInViaUi(page, guestEmail, TEST_PASSWORD),
      signInViaUi(hostPage, hostEmail, TEST_PASSWORD),
    ]);

    // Guest initiates conversation from Listing Detail and sends a message.
    await page.goto(`/listings/${listingId}`);
    const openConvPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Message Host" }).click();
    const openConvResponse = await openConvPromise;
    expect(openConvResponse.status()).toBe(201);
    const openedConv = (await openConvResponse.json()) as {
      conversation: { id: string };
    };
    const conversationId = openedConv.conversation.id;
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const guestComposer = page.getByRole("region", { name: "Send a message" });
    const guestSendPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/messages`) &&
        response.request().method() === "POST",
    );
    await guestComposer
      .getByRole("textbox", { name: "Message" })
      .fill(guestMessage);
    await guestComposer.getByRole("button", { name: "Send message" }).click();
    expect((await guestSendPromise).status()).toBe(201);

    const guestThread = page.getByRole("region", { name: "Message thread" });
    await expect(guestThread.getByText(guestMessage)).toBeVisible();

    // Third-party access to this conversation is blocked with 403.
    const outsiderResponse = await outsiderCtx.get(
      `/api/v1/conversations/${conversationId}`,
    );
    expect(outsiderResponse.status()).toBe(403);

    // Host opens /notifications, sees unread new_message, clicks to mark read and jump to /inbox/[id].
    await hostPage.goto("/notifications");
    const notificationsRegion = hostPage.getByRole("region", {
      name: "Your notifications",
    });
    const newMessageCard = notificationsRegion.getByRole("article", {
      name: `New message from ${guestName}: ${listingTitle}`,
    });
    await expect(newMessageCard).toBeVisible();
    await expect(newMessageCard).toHaveAttribute("data-unread", "true");

    const markReadPromise = hostPage.waitForResponse(
      (response) =>
        /\/api\/v1\/notifications\/[^/]+\/read$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await newMessageCard
      .getByRole("button", { name: "Open conversation" })
      .click();
    expect((await markReadPromise).status()).toBe(200);
    await expect(hostPage).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const hostThread = hostPage.getByRole("region", { name: "Message thread" });
    await expect(hostThread.getByText(guestMessage)).toBeVisible();

    const hostComposer = hostPage.getByRole("region", {
      name: "Send a message",
    });
    const hostSendPromise = hostPage.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/messages`) &&
        response.request().method() === "POST",
    );
    await hostComposer
      .getByRole("textbox", { name: "Message" })
      .fill(hostReply);
    await hostComposer.getByRole("button", { name: "Send message" }).click();
    expect((await hostSendPromise).status()).toBe(201);
    await expect(hostThread.getByText(hostReply)).toBeVisible();

    // Guest switches Guest -> Host -> Guest and verifies the conversation and Host reply remain intact.
    const toHostPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Host" }).click();
    expect((await toHostPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const toGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await toGuestPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    await expect(guestThread.getByText(guestMessage)).toBeVisible();
    await expect(guestThread.getByText(hostReply)).toBeVisible({
      timeout: POLL_SYNC_TIMEOUT_MS,
    });

    // Verify local Mailpit emails for both participants.
    const [hostMail, guestMail] = await Promise.all([
      waitForMailpitMessageMatching(request, hostEmail, guestMessage),
      waitForMailpitMessageMatching(request, guestEmail, hostReply),
    ]);
    expect(hostMail.Subject).toContain(listingTitle);
    expect(guestMail.Subject).toContain(listingTitle);
  });

  test("Flows 5 & 6 (AC-P0-6.1..6.4, AC-P0-8.1..8.3): Guest cancels confirmed stay releasing dates, saves favorite, reviews completed stay, and Host posts public reply", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(STAY_MONTH_OFFSET);
    const hostName = `Nora Host ${tag}`;
    const guestAName = `Lucas Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p13-f56-host-${tag}`);
    const guestAEmail = uniqueEmail(`e2e-p13-f56-guesta-${tag}`);
    const guestBEmail = uniqueEmail(`e2e-p13-f56-guestb-${tag}`);
    const cancelListingTitle = `Cedar Bluff Flat ${tag}`;
    const reviewListingTitle = `Maple Crest Loft ${tag}`;
    const secretAddress = `315 Cedar Bluff Rd ${tag}`;
    const secretInstructions = `Side door code ${tag}-6612`;
    const reviewComment = `Super clean apartment, accurate photos, and seamless check-in for ${tag}.`;
    const hostReplyText = `Thanks for staying with us ${guestAName}! You are welcome back anytime.`;

    const [hostCtx, guestACtx, guestBCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: hostName,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: guestAName,
        email: guestAEmail,
        password: TEST_PASSWORD,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Theo Rebook ${tag}`,
        email: guestBEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const [cancelListingId, reviewListingId] = await Promise.all([
      seedPublishedListing(hostCtx, {
        title: cancelListingTitle,
        city: "Portland",
        neighborhood: "Hawthorne",
        fullAddress: secretAddress,
        checkInInstructions: secretInstructions,
        cancellationPolicy: "moderate",
      }),
      seedPublishedListing(hostCtx, {
        title: reviewListingTitle,
        city: "Denver",
        neighborhood: "LoDo",
        fullAddress: `1410 Blake St ${tag}`,
        checkInInstructions: `Keypad ${tag}-7741`,
        cancellationPolicy: "flexible",
      }),
    ]);

    const [cancelBookingId, completedBookingId] = await Promise.all([
      createConfirmedBooking(hostCtx, guestACtx, {
        listingId: cancelListingId,
        checkIn: `${stayMonth}-10`,
        checkOut: `${stayMonth}-12`,
      }),
      createConfirmedBooking(hostCtx, guestACtx, {
        listingId: reviewListingId,
        checkIn: `${stayMonth}-04`,
        checkOut: `${stayMonth}-06`,
      }),
    ]);

    // Scope maintenance to reviewListingId so concurrent E2E specs are unaffected.
    const maintenanceRes = await request.post(
      `${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`,
      {
        data: {
          now: `${stayMonth}-07T00:00:00.000Z`,
          listing_id: reviewListingId,
        },
      },
    );
    expect(maintenanceRes.status()).toBe(200);
    const maintenanceBody = (await maintenanceRes.json()) as {
      completed_count: number;
    };
    expect(maintenanceBody.completed_count).toBeGreaterThanOrEqual(1);

    const hostBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await Promise.all([
      signInViaUi(page, guestAEmail, TEST_PASSWORD),
      signInViaUi(hostPage, hostEmail, TEST_PASSWORD),
    ]);

    // Flow 5: Guest previews free_cancel on confirmed stay and cancels; Guest B rebooks the same dates.
    await page.goto(`/trips/${cancelBookingId}`);
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(page.getByText(secretAddress)).toBeVisible();

    const previewPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/bookings/${cancelBookingId}/cancel-preview`) &&
        response.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Cancel booking" }).click();
    expect((await previewPromise).status()).toBe(200);
    await expect(
      page.getByText("Free cancellation", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("$0 reference fee", { exact: true }),
    ).toBeVisible();

    const cancelPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/bookings/${cancelBookingId}/cancel`) &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    expect((await cancelPromise).status()).toBe(200);
    await expect(
      page.getByText("Cancelled by guest", { exact: true }),
    ).toBeVisible();
    expect(await page.locator("body").innerText()).not.toContain(secretAddress);

    // Dates [10, 12) are released immediately so Guest B books and Host confirms them.
    await createConfirmedBooking(hostCtx, guestBCtx, {
      listingId: cancelListingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
    });

    // Flow 6: Guest saves listing on Explore and verifies it appears on /wishlist.
    await page.goto(`/?q=${encodeURIComponent(tag)}`);
    const exploreCard = page.getByRole("article", { name: reviewListingTitle });
    await expect(exploreCard).toBeVisible();

    const favPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/favorites/${reviewListingId}`) &&
        response.request().method() === "PUT",
    );
    await exploreCard.getByRole("button", { name: "Save to wishlist" }).click();
    expect((await favPromise).status()).toBe(200);

    await page.goto("/wishlist");
    await expect(
      page.getByRole("article", { name: reviewListingTitle }),
    ).toBeVisible();

    // Flow 6: Guest submits a 5-star review (>= 10 chars) for the completed booking.
    await page.goto(`/trips/${completedBookingId}`);
    const reviewSection = page.getByRole("region", {
      name: "Review your stay",
    });
    await expect(reviewSection).toBeVisible();
    await reviewSection
      .getByRole("radiogroup", { name: "Star rating" })
      .getByRole("radio", { name: "5 stars" })
      .click();
    await reviewSection.getByLabel("Public review").fill(reviewComment);

    const reviewPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/api/v1/bookings/${completedBookingId}/review`) &&
        response.request().method() === "POST",
    );
    await reviewSection.getByRole("button", { name: "Submit review" }).click();
    const reviewResponse = await reviewPromise;
    expect(reviewResponse.status()).toBe(201);
    const createdReview = (await reviewResponse.json()) as {
      review: { id: string };
    };
    await expect(
      page.getByRole("region", { name: "Your review" }).getByText(reviewComment),
    ).toBeVisible();

    // Flow 6: Host sees the new review on /host/reviews and submits a public reply.
    await hostPage.goto("/host/reviews");
    const hostReviewsRegion = hostPage.getByRole("region", {
      name: "Guest reviews for your listings",
    });
    const reviewCard = hostReviewsRegion.getByRole("article", {
      name: `Review for ${reviewListingTitle} by ${guestAName}`,
    });
    await expect(reviewCard).toBeVisible();
    await reviewCard.getByLabel("Public reply").fill(hostReplyText);

    const replyPromise = hostPage.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/api/v1/reviews/${createdReview.review.id}/reply`) &&
        response.request().method() === "POST",
    );
    await reviewCard.getByRole("button", { name: "Post public reply" }).click();
    expect((await replyPromise).status()).toBe(200);
    await expect(reviewCard.getByText(hostReplyText)).toBeVisible();

    // Public Listing Detail displays 5.0 rating, Guest review, and Host reply.
    await page.goto(`/listings/${reviewListingId}`);
    await expect(page.getByText("5.0 (1 review)")).toBeVisible();
    const publicReviewsRegion = page.getByRole("region", {
      name: /5\.0 · 1 review/,
    });
    await expect(publicReviewsRegion.getByText(reviewComment)).toBeVisible();
    await expect(publicReviewsRegion.getByText(hostReplyText)).toBeVisible();
  });

  test("Responsive Desktop 1280x800: zero horizontal overflow, zero pageerror, 100% EN and no standalone Airbnb across all primary routes", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    await runFullRouteResponsiveAudit({
      page,
      browser,
      apiRequest: playwright.request,
      request,
      trackedApiContexts: apiContextsToDispose,
      trackedBrowserContexts: browserContextsToClose,
      viewport: DESKTOP_VIEWPORT,
      prefix: "e2e-p13-r1280",
    });
  });

  test("Responsive Mobile 375x812: zero horizontal overflow, zero pageerror, 100% EN and no standalone Airbnb across all primary routes", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    await runFullRouteResponsiveAudit({
      page,
      browser,
      apiRequest: playwright.request,
      request,
      trackedApiContexts: apiContextsToDispose,
      trackedBrowserContexts: browserContextsToClose,
      viewport: MOBILE_VIEWPORT,
      prefix: "e2e-p13-r375",
    });
  });

  test("Offline & Retry recovery on Explore (/), Trips (/trips), and Wishlist (/wishlist)", async ({
    page,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(STAY_MONTH_OFFSET);
    const hostEmail = uniqueEmail(`e2e-p13-offline-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p13-offline-guest-${tag}`);
    const listingTitle = `Harbor Signal Studio ${tag}`;

    const [hostCtx, guestCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Elena OfflineHost ${tag}`,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Owen OfflineGuest ${tag}`,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Seattle",
      neighborhood: "Fremont",
      fullAddress: `2901 Fremont Ave N ${tag}`,
      checkInInstructions: `Door code ${tag}-9090`,
    });

    const [, favRes] = await Promise.all([
      createConfirmedBooking(hostCtx, guestCtx, {
        listingId,
        checkIn: `${stayMonth}-18`,
        checkOut: `${stayMonth}-20`,
      }),
      guestCtx.put(`/api/v1/favorites/${listingId}`),
    ]);
    expect(favRes.status()).toBe(200);

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, guestEmail, TEST_PASSWORD);

    const apiAbortPattern = "**/api/v1/**";
    const mainRegion = page.getByRole("main");

    // 1. Explore (/): simulate API disconnect on re-search, confirm alert + Retry, then recover.
    await page.goto(`/?q=${encodeURIComponent(tag)}`);
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();

    await page.route(apiAbortPattern, (route) => route.abort("failed"));
    await mainRegion.getByRole("button", { name: "Search", exact: true }).click();

    const exploreAlert = mainRegion.getByRole("alert");
    await expect(exploreAlert).toBeVisible();
    await expect(exploreAlert).toContainText("Unable to load published stays");
    const exploreRetryBtn = exploreAlert.getByRole("button", {
      name: "Retry",
      exact: true,
    });
    await expect(exploreRetryBtn).toBeVisible();

    await page.unroute(apiAbortPattern);
    const exploreRecoveryPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/listings") &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    await exploreRetryBtn.click();
    await exploreRecoveryPromise;
    await expect(exploreAlert).toHaveCount(0);
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();

    // 2. Trips (/trips): simulate API disconnect on Refresh, confirm alert + Retry, then recover.
    await page.goto("/trips");
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();
    const tripsRefreshBtn = mainRegion.getByRole("button", {
      name: "Refresh",
      exact: true,
    });
    await expect(tripsRefreshBtn).toBeEnabled();

    await page.route(apiAbortPattern, (route) => route.abort("failed"));
    await tripsRefreshBtn.click();

    const tripsAlert = mainRegion.getByRole("alert");
    await expect(tripsAlert).toBeVisible();
    await expect(tripsAlert).toContainText("Unable to load trips");
    const tripsRetryBtn = tripsAlert.getByRole("button", {
      name: "Retry",
      exact: true,
    });
    await expect(tripsRetryBtn).toBeVisible();

    await page.unroute(apiAbortPattern);
    const tripsRecoveryPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/bookings/trips") &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    await tripsRetryBtn.click();
    await tripsRecoveryPromise;
    await expect(tripsAlert).toHaveCount(0);
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();

    // 3. Wishlist (/wishlist): simulate API disconnect on Refresh, confirm alert + Retry, then recover.
    await page.goto("/wishlist");
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();
    const wishlistRefreshBtn = mainRegion.getByRole("button", {
      name: "Refresh",
      exact: true,
    });
    await expect(wishlistRefreshBtn).toBeEnabled();

    await page.route(apiAbortPattern, (route) => route.abort("failed"));
    await wishlistRefreshBtn.click();

    const wishlistAlert = mainRegion.getByRole("alert");
    await expect(wishlistAlert).toBeVisible();
    await expect(wishlistAlert).toContainText(
      /Unable to load|Could not reach|try again/i,
    );
    const wishlistRetryBtn = wishlistAlert.getByRole("button", {
      name: "Retry",
      exact: true,
    });
    await expect(wishlistRetryBtn).toBeVisible();

    await page.unroute(apiAbortPattern);
    const wishlistRecoveryPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/favorites") &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    await wishlistRetryBtn.click();
    await wishlistRecoveryPromise;
    await expect(wishlistAlert).toHaveCount(0);
    await expect(
      mainRegion.getByRole("article", { name: listingTitle }),
    ).toBeVisible();
  });
});
