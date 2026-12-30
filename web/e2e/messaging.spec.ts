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
const DESKTOP_VIEWPORT = { width: 1280, height: 900 } as const;
const MOBILE_VIEWPORT = { width: 375, height: 812 } as const;
const MIN_TOUCH_TARGET_PX = 40;
const MAILPIT_POLL_TIMEOUT_MS = 5_000;
const POLL_SYNC_TIMEOUT_MS = 8_000;
const BOOKING_MONTH_OFFSET = 3;
const TEST_PASSWORD = "Password123!";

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
  // Track immediately so afterEach always disposes the context even if setup throws.
  trackedContexts.push(ctx);

  const registerResponse = await ctx.post("/api/v1/auth/register", {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(registerResponse.status()).toBe(201);

  if (params.switchToHost) {
    const modeResponse = await ctx.patch("/api/v1/profile/mode", {
      data: { active_mode: "host" },
    });
    expect(modeResponse.status()).toBe(200);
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
        "Bright coastal apartment with fast fiber Wi-Fi, stocked kitchen, and quiet desk.",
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
      nightly_price_cents: 16000,
      cleaning_fee_cents: 3500,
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
        caption: "Sunlit living area",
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
  const bookingResponse = await guestCtx.post("/api/v1/bookings", {
    data: {
      listing_id: params.listingId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests_count: params.guestsCount ?? 2,
      guest_note: params.guestNote ?? null,
    },
  });
  expect(bookingResponse.status()).toBe(201);
  const body = (await bookingResponse.json()) as { booking: { id: string } };
  return body.booking.id;
}

async function createConversationViaApi(
  guestCtx: APIRequestContext,
  listingId: string,
): Promise<string> {
  const conversationResponse = await guestCtx.post("/api/v1/conversations", {
    data: { listing_id: listingId },
  });
  expect(conversationResponse.status()).toBe(201);
  const body = (await conversationResponse.json()) as {
    conversation: { id: string };
  };
  return body.conversation.id;
}

async function sendMessageViaApi(
  senderCtx: APIRequestContext,
  conversationId: string,
  body: string,
): Promise<void> {
  const messageResponse = await senderCtx.post(
    `/api/v1/conversations/${conversationId}/messages`,
    {
      data: { body },
    },
  );
  expect(messageResponse.status()).toBe(201);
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

test.describe("Guest-Host messaging, 5s polling, mode switch retention, 403 isolation, and mobile Retry", () => {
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

  test("AC-P0-7.1: Guest and Host exchange messages with 5s polling auto-update, read status, and Mailpit notifications", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const hostName = `Claire Host ${tag}`;
    const guestName = `Noah Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p10-t1-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p10-t1-guest-${tag}`);
    const listingTitle = `Harbor Loft ${tag}`;
    const guestMessage = `Hello ${hostName}, can we drop bags around noon? (${tag})`;
    const hostReply = `Welcome ${guestName}, noon bag drop works great! (${tag})`;

    const [hostCtx] = await Promise.all([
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
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Seattle",
      neighborhood: "Fremont",
      fullAddress: `410 Canal St Unit ${tag}`,
      checkInInstructions: `Keypad ${tag}-4410`,
    });

    const hostBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    // Sign both participants in up front so Host replies before Guest's first 5s poll tick.
    await Promise.all([
      signInViaUi(page, guestEmail, TEST_PASSWORD),
      signInViaUi(hostPage, hostEmail, TEST_PASSWORD),
    ]);

    // Guest opens listing detail and launches a new conversation via Message Host.
    await page.goto(`/listings/${listingId}`);
    const openConvPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Message Host" }).click();
    const openConvResponse = await openConvPromise;
    expect(openConvResponse.status()).toBe(201);
    const openedBody = (await openConvResponse.json()) as {
      conversation: { id: string };
    };
    const conversationId = openedBody.conversation.id;
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    // Verify blank/whitespace message triggers inline validation and sends zero POST requests.
    let messagePostCount = 0;
    const countPosts = (req: { url: () => string; method: () => string }) => {
      if (
        req.url().includes(`/api/v1/conversations/${conversationId}/messages`) &&
        req.method() === "POST"
      ) {
        messagePostCount += 1;
      }
    };
    const guestComposer = page.getByRole("region", { name: "Send a message" });
    const guestMessageInput = guestComposer.getByRole("textbox", {
      name: "Message",
    });
    page.on("request", countPosts);
    try {
      await guestMessageInput.fill("   ");
      await guestComposer.getByRole("button", { name: "Send message" }).click();
      await expect(guestComposer.getByRole("alert")).toBeVisible();
      expect(messagePostCount).toBe(0);
    } finally {
      page.off("request", countPosts);
    }

    // Guest sends the first message.
    const guestSendPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/messages`) &&
        response.request().method() === "POST",
    );
    await guestMessageInput.fill(guestMessage);
    await guestComposer.getByRole("button", { name: "Send message" }).click();
    expect((await guestSendPromise).status()).toBe(201);

    const guestThread = page.getByRole("region", { name: "Message thread" });
    await expect(guestThread.getByText(guestMessage)).toBeVisible();

    // Host receives local Mailpit notification email for Guest's message.
    const hostMail = await waitForMailpitMessageMatching(
      request,
      hostEmail,
      guestMessage,
    );
    expect(hostMail.Subject).toContain(listingTitle);
    expect(`${hostMail.Text}\n${hostMail.HTML}`).toContain(
      `/inbox/${conversationId}`,
    );

    // Host opens /inbox, sees "1 unread", enters conversation (auto mark-read), and replies.
    await hostPage.goto("/inbox");
    const hostCard = hostPage.getByRole("article", {
      name: `${guestName} — ${listingTitle}`,
    });
    await expect(hostCard).toBeVisible();
    await expect(hostCard.getByText("1 unread", { exact: true })).toBeVisible();

    const hostReadPromise = hostPage.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/read`) &&
        response.request().method() === "POST",
    );
    await hostCard.getByRole("link").click();
    expect((await hostReadPromise).status()).toBe(200);
    await expect(hostPage).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const hostThread = hostPage.getByRole("region", {
      name: "Message thread",
    });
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
    await hostComposer.getByRole("textbox", { name: "Message" }).fill(hostReply);
    await hostComposer.getByRole("button", { name: "Send message" }).click();
    expect((await hostSendPromise).status()).toBe(201);
    await expect(hostThread.getByText(hostReply)).toBeVisible();

    // Without reloading Guest's page, 5s polling displays Host's reply and marks Guest's message as Read.
    await expect(guestThread.getByText(hostReply)).toBeVisible({
      timeout: POLL_SYNC_TIMEOUT_MS,
    });
    const guestOwnMessageItem = guestThread
      .getByRole("listitem")
      .filter({ hasText: guestMessage });
    await expect(
      guestOwnMessageItem.getByText("Read", { exact: true }),
    ).toBeVisible({ timeout: POLL_SYNC_TIMEOUT_MS });

    // Guest receives local Mailpit notification email for Host's reply.
    const guestMail = await waitForMailpitMessageMatching(
      request,
      guestEmail,
      hostReply,
    );
    expect(guestMail.Subject).toContain(listingTitle);
    expect(`${guestMail.Text}\n${guestMail.HTML}`).toContain(
      `/inbox/${conversationId}`,
    );
  });

  test("Reuses the single (listing_id, guest_id) conversation across Listing Detail, Trip Detail, and Host Bookings, and hides Message Host for listing owner", async ({
    page,
    browser,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Elena Host ${tag}`;
    const guestName = `Owen Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p10-t2-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p10-t2-guest-${tag}`);
    const listingTitle = `Cedar Terrace ${tag}`;
    const preBookingMessage = `Question before booking ${listingTitle} (${tag}).`;

    const [hostCtx, guestCtx] = await Promise.all([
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
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Portland",
      neighborhood: "Pearl District",
      fullAddress: `805 NW Glisan St ${tag}`,
      checkInInstructions: `Front desk lockbox ${tag}`,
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

    // 1. Guest starts conversation from Listing Detail and sends a pre-booking message.
    await page.goto(`/listings/${listingId}`);
    const createConvPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Message Host" }).click();
    const createConvResponse = await createConvPromise;
    expect(createConvResponse.status()).toBe(201);
    const { conversation } = (await createConvResponse.json()) as {
      conversation: { id: string };
    };
    const conversationId = conversation.id;
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const sendPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/messages`) &&
        response.request().method() === "POST",
    );
    await page.getByRole("textbox", { name: "Message" }).fill(preBookingMessage);
    await page.getByRole("button", { name: "Send message" }).click();
    expect((await sendPromise).status()).toBe(201);
    await expect(
      page.getByRole("region", { name: "Message thread" }).getByText(preBookingMessage),
    ).toBeVisible();

    // 2. Guest creates a booking; opening Message Host from /trips/[bookingId] reuses the same conversation.
    const bookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: "Excited for our Portland stay.",
    });

    await page.goto(`/trips/${bookingId}`);
    const reopenFromTripPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Message Host" }).click();
    expect((await reopenFromTripPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));
    await expect(
      page.getByRole("region", { name: "Message thread" }).getByText(preBookingMessage),
    ).toBeVisible();
    await expect(
      page.getByText("Pending approval", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "View trip" })).toHaveAttribute(
      "href",
      `/trips/${bookingId}`,
    );

    // 3. Host opens Message Guest from /host/bookings and lands on the exact same conversation.
    await hostPage.goto("/host/bookings");
    const hostBookingCard = hostPage.getByRole("article", {
      name: `${listingTitle} — ${guestName}`,
    });
    await expect(hostBookingCard).toBeVisible();

    const reopenFromHostPromise = hostPage.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    );
    await hostBookingCard
      .getByRole("button", { name: "Message Guest" })
      .click();
    expect((await reopenFromHostPromise).status()).toBe(200);
    await expect(hostPage).toHaveURL(new RegExp(`/inbox/${conversationId}$`));
    await expect(
      hostPage
        .getByRole("region", { name: "Message thread" })
        .getByText(preBookingMessage),
    ).toBeVisible();
    await expect(
      hostPage.getByText("Pending approval", { exact: true }),
    ).toBeVisible();
    await expect(
      hostPage.getByRole("link", { name: "View host bookings" }),
    ).toHaveAttribute("href", "/host/bookings");

    // 4. Listing owner does not see Message Host on their own listing detail page.
    await hostPage.goto(`/listings/${listingId}`);
    await expect(
      hostPage.getByRole("heading", { name: `Hosted by ${hostName}` }),
    ).toBeVisible();
    await expect(
      hostPage.getByRole("button", { name: "Message Host" }),
    ).toHaveCount(0);
    await expect(
      hostPage.getByRole("link", { name: "Message Host" }),
    ).toHaveCount(0);
  });

  test("Switching Guest <-> Host keeps active conversation and inbox intact, and blocks third-party access with 403", async ({
    page,
    browser,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const hostName = `Maya Host ${tag}`;
    const guestName = `Lucas Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p10-t3-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p10-t3-guest-${tag}`);
    const intruderEmail = uniqueEmail(`e2e-p10-t3-intruder-${tag}`);
    const listingTitle = `Maple Studio ${tag}`;
    const privateMessage = `Private arrival note for ${listingTitle} (${tag}).`;

    const [hostCtx, guestCtx, intruderCtx] = await Promise.all([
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
        fullName: `Intruder ${tag}`,
        email: intruderEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Austin",
      neighborhood: "South Congress",
      fullAddress: `1500 S Congress Ave ${tag}`,
      checkInInstructions: `Smart lock ${tag}-9921`,
    });

    const conversationId = await createConversationViaApi(guestCtx, listingId);
    await sendMessageViaApi(guestCtx, conversationId, privateMessage);

    const intruderBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(intruderBrowserCtx);
    const intruderPage = await intruderBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await Promise.all([
      signInViaUi(page, guestEmail, TEST_PASSWORD),
      signInViaUi(intruderPage, intruderEmail, TEST_PASSWORD),
    ]);

    // Guest opens conversation and switches to Host mode: URL and thread stay intact.
    await page.goto(`/inbox/${conversationId}`);
    await expect(page.getByText(privateMessage)).toBeVisible();

    const switchToHostPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Host" }).click();
    expect((await switchToHostPromise).status()).toBe(200);
    await expect(
      page.getByRole("button", { name: "Switch to Guest" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));
    await expect(page.getByText(privateMessage)).toBeVisible();

    // Navigating to Inbox while in Host mode still lists the Guest conversation.
    const primaryNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    await expect(
      primaryNav.getByRole("link", { name: "Host Hub" }),
    ).toBeVisible();
    await primaryNav.getByRole("link", { name: "Inbox" }).click();
    await expect(page).toHaveURL(/\/inbox$/);
    const guestConvCard = page.getByRole("article", {
      name: `${hostName} — ${listingTitle}`,
    });
    await expect(guestConvCard).toBeVisible();

    // Switching back to Guest keeps Inbox URL and conversation intact.
    const switchToGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await switchToGuestPromise).status()).toBe(200);
    await expect(
      page.getByRole("button", { name: "Switch to Host" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(guestConvCard).toBeVisible();

    // Third-party user sees Access denied (403) in UI and receives 403 on all direct API calls.
    await intruderPage.goto(`/inbox/${conversationId}`);
    await expect(
      intruderPage.getByRole("heading", { name: "Access denied" }),
    ).toBeVisible();
    await expect(intruderPage.getByText(privateMessage)).toHaveCount(0);

    const [getResponse, sendResponse, readResponse] = await Promise.all([
      intruderCtx.get(`/api/v1/conversations/${conversationId}`),
      intruderCtx.post(`/api/v1/conversations/${conversationId}/messages`, {
        data: { body: "Unauthorized message attempt." },
      }),
      intruderCtx.post(`/api/v1/conversations/${conversationId}/read`),
    ]);
    expect(getResponse.status()).toBe(403);
    expect(sendResponse.status()).toBe(403);
    expect(readResponse.status()).toBe(403);
  });

  test("Mobile 375x812: /inbox and /inbox/[id] have zero horizontal overflow and recover from network failures via Retry", async ({
    page,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 8);
    const hostName = `Devon Host ${tag}`;
    const guestName = `Aria Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p10-t4-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p10-t4-guest-${tag}`);
    const listingTitle = `Bayside Suite ${tag}`;
    const initialMessage = `Checking parking details for ${listingTitle} (${tag}).`;
    const retriedMessage = `Retried message after network recovery (${tag}).`;

    const [hostCtx, guestCtx] = await Promise.all([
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
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "San Diego",
      neighborhood: "Little Italy",
      fullAddress: `2120 India St ${tag}`,
      checkInInstructions: `Garage code ${tag}-3002`,
    });

    const conversationId = await createConversationViaApi(guestCtx, listingId);
    await sendMessageViaApi(guestCtx, conversationId, initialMessage);

    await page.setViewportSize(MOBILE_VIEWPORT);
    await signInViaUi(page, guestEmail, TEST_PASSWORD);

    // Verify /inbox at 375x812: no overflow, >= 40px targets, and network Retry recovery.
    await page.goto("/inbox");
    const inboxRegion = page.getByRole("region", {
      name: "Your conversations",
    });
    const conversationCard = inboxRegion.getByRole("article", {
      name: `${hostName} — ${listingTitle}`,
    });
    await expect(conversationCard).toBeVisible();

    const inboxOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(inboxOverflow).toBeLessThanOrEqual(0);

    const refreshInboxBtn = inboxRegion.getByRole("button", {
      name: "Refresh",
    });
    const refreshInboxBox = await refreshInboxBtn.boundingBox();
    expect(refreshInboxBox?.height ?? 0).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );

    await page.route("**/api/v1/conversations", async (route) => {
      if (route.request().method() === "GET") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await refreshInboxBtn.click();
    const inboxAlert = inboxRegion.getByRole("alert");
    await expect(inboxAlert).toBeVisible();
    await expect(inboxAlert).toContainText("Unable to load inbox");

    const inboxRetryBtn = inboxAlert.getByRole("button", { name: "Retry" });
    const inboxRetryBox = await inboxRetryBtn.boundingBox();
    expect(inboxRetryBox?.height ?? 0).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );

    await page.unroute("**/api/v1/conversations");
    const retryInboxPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "GET",
    );
    await inboxRetryBtn.click();
    expect((await retryInboxPromise).status()).toBe(200);
    await expect(inboxAlert).toBeHidden();
    await expect(conversationCard).toBeVisible();

    // Open /inbox/[id] at 375x812: no overflow, composer fits viewport, and send Retry recovery.
    await conversationCard.getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    const threadRegion = page.getByRole("region", { name: "Message thread" });
    await expect(threadRegion.getByText(initialMessage)).toBeVisible();

    const detailOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(detailOverflow).toBeLessThanOrEqual(0);

    const composerRegion = page.getByRole("region", {
      name: "Send a message",
    });
    const messageInput = composerRegion.getByRole("textbox", {
      name: "Message",
    });
    const sendBtn = composerRegion.getByRole("button", {
      name: "Send message",
    });

    const inputBox = await messageInput.boundingBox();
    const sendBox = await sendBtn.boundingBox();
    expect(inputBox).not.toBeNull();
    expect((inputBox?.x ?? 0) + (inputBox?.width ?? 0)).toBeLessThanOrEqual(
      MOBILE_VIEWPORT.width,
    );
    expect(sendBox).not.toBeNull();
    expect((sendBox?.x ?? 0) + (sendBox?.width ?? 0)).toBeLessThanOrEqual(
      MOBILE_VIEWPORT.width,
    );
    expect(sendBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);

    await page.route(
      `**/api/v1/conversations/${conversationId}/messages`,
      async (route) => {
        if (route.request().method() === "POST") {
          await route.abort("failed");
          return;
        }
        await route.continue();
      },
    );

    await messageInput.fill(retriedMessage);
    await sendBtn.click();

    const sendAlert = composerRegion.getByRole("alert");
    await expect(sendAlert).toBeVisible();
    const sendRetryBtn = sendAlert.getByRole("button", { name: "Retry" });
    const sendRetryBox = await sendRetryBtn.boundingBox();
    expect(sendRetryBox?.height ?? 0).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    // Draft text remains intact so Retry can resend without retyping.
    await expect(messageInput).toHaveValue(retriedMessage);

    await page.unroute(`**/api/v1/conversations/${conversationId}/messages`);
    const retrySendPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/conversations/${conversationId}/messages`) &&
        response.request().method() === "POST",
    );
    await sendRetryBtn.click();
    expect((await retrySendPromise).status()).toBe(201);
    await expect(sendAlert).toBeHidden();
    await expect(messageInput).toHaveValue("");
    await expect(threadRegion.getByText(retriedMessage)).toBeVisible();
  });
});
