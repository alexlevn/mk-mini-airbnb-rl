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
const MAILPIT_LIST_LIMIT = 500;
const POLL_SYNC_TIMEOUT_MS = 8_000;
const BOOKING_MONTH_OFFSET = 4;
const TAG_UUID_LENGTH = 8;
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

interface NotificationListPayload {
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    reference_type: string;
    reference_id: string;
    read_at: string | null;
  }>;
  unread_count: number;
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
  const createResponse = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Quiet sunlit apartment with fast Wi-Fi, equipped kitchen, and self check-in.",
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
      nightly_price_cents: 17500,
      cleaning_fee_cents: 3000,
      min_nights: 2,
      cancellation_policy: "moderate",
    },
  });
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()) as { listing: { id: string } };
  const listingId = created.listing.id;

  const uploadResponse = await hostCtx.post(
    `/api/v1/host/listings/${listingId}/photos`,
    {
      multipart: {
        photo: {
          name: "cover.png",
          mimeType: "image/png",
          buffer: VALID_PNG,
        },
        caption: "Bright living room",
      },
    },
  );
  expect(uploadResponse.status()).toBe(201);

  const publishResponse = await hostCtx.patch(
    `/api/v1/host/listings/${listingId}/status`,
    {
      data: { status: "published" },
    },
  );
  expect(publishResponse.status()).toBe(200);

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

async function cancelBookingViaApi(
  guestCtx: APIRequestContext,
  bookingId: string,
  reason: string,
): Promise<void> {
  const cancelResponse = await guestCtx.post(
    `/api/v1/bookings/${bookingId}/cancel`,
    {
      data: { reason },
    },
  );
  expect(cancelResponse.status()).toBe(200);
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
        // Use a high limit so concurrent E2E specs do not push this email off Mailpit's first page.
        const listResponse = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages?limit=${MAILPIT_LIST_LIMIT}`,
        );
        if (!listResponse.ok()) {
          return false;
        }
        const payload = (await listResponse.json()) as MailpitMessagesResponse;
        const matched = (payload.messages ?? []).filter((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );

        for (const summary of matched) {
          const detailResponse = await request.get(
            `${MAILPIT_API_BASE_URL}/api/v1/message/${summary.ID}`,
          );
          if (!detailResponse.ok()) {
            continue;
          }
          const detail = (await detailResponse.json()) as MailpitMessageDetail;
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

test.describe("Notification center, 5s unread polling, deep navigation, 403 isolation, Mailpit, and mobile Retry", () => {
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

  test("AC-P0-7.2: 5s header polling updates unread badge, clicking notification marks read and deep-links Host Bookings and Trip Detail with Mailpit emails", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Hannah Host ${tag}`;
    const guestName = `Liam Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p11-t1-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p11-t1-guest-${tag}`);
    const listingTitle = `Harbor View Loft ${tag}`;
    const fullAddress = `914 Alaskan Way Unit ${tag}`;
    const checkInInstructions = `Smart lock PIN ${tag}-7812`;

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
      city: "Seattle",
      neighborhood: "Waterfront",
      fullAddress,
      checkInInstructions,
    });

    const hostBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    // Wait for Host's initial unread-count fetch (0) before creating the booking so badge=1 proves the 5s poll tick.
    const initialUnreadPromise = hostPage.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/notifications/unread-count") &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    await Promise.all([
      signInViaUi(hostPage, hostEmail, TEST_PASSWORD),
      signInViaUi(page, guestEmail, TEST_PASSWORD),
    ]);
    const initialUnreadBody = (await (await initialUnreadPromise).json()) as {
      unread_count: number;
    };
    expect(initialUnreadBody.unread_count).toBe(0);

    const hostPrimaryNav = hostPage.getByRole("navigation", {
      name: "Primary navigation",
    });
    const hostNotificationsLink = hostPrimaryNav.getByRole("link", {
      name: /^Notifications/,
    });
    const hostBadge = hostNotificationsLink.getByTestId(
      "notifications-unread-badge",
    );
    await expect(hostNotificationsLink).toBeVisible();
    await expect(hostBadge).toHaveCount(0);

    // Guest submits a booking request while Host stays on "/" without reloading.
    const bookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-10`,
      checkOut: `${stayMonth}-12`,
      guestNote: `Arrival note ${tag}`,
    });

    // Within 8s (5s polling interval), Host's SiteHeader badge updates automatically to 1.
    await expect(hostBadge).toHaveText("1", { timeout: POLL_SYNC_TIMEOUT_MS });
    await expect(hostNotificationsLink).toHaveAttribute(
      "aria-label",
      "Notifications, 1 unread",
    );

    // Host navigates to /notifications, sees unread booking_requested, and opens it.
    await hostNotificationsLink.click();
    await expect(hostPage).toHaveURL(/\/notifications$/);

    const hostNotificationsRegion = hostPage.getByRole("region", {
      name: "Your notifications",
    });
    const requestCard = hostNotificationsRegion.getByRole("article", {
      name: `New booking request: ${listingTitle}`,
    });
    await expect(requestCard).toBeVisible();
    await expect(requestCard).toHaveAttribute("data-unread", "true");

    const hostMarkReadPromise = hostPage.waitForResponse(
      (response) =>
        /\/api\/v1\/notifications\/[^/]+\/read$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await requestCard.getByRole("button", { name: "Open booking" }).click();
    expect((await hostMarkReadPromise).status()).toBe(200);

    await expect(hostPage).toHaveURL(
      new RegExp(`/host/bookings\\?booking=${bookingId}$`),
    );
    await expect(hostBadge).toHaveCount(0);

    // Highlighted host booking card is marked from notification; Host confirms it.
    const hostBookingCard = hostPage.getByRole("article", {
      name: `${listingTitle} — ${guestName}`,
    });
    await expect(hostBookingCard).toBeVisible();
    await expect(hostBookingCard).toHaveAttribute("data-highlighted", "true");
    await expect(
      hostBookingCard.getByText("From notification", { exact: true }),
    ).toBeVisible();

    const confirmPromise = hostPage.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/host/bookings/${bookingId}/confirm`) &&
        response.request().method() === "POST",
    );
    await hostBookingCard
      .getByRole("button", { name: "Confirm booking" })
      .click();
    expect((await confirmPromise).status()).toBe(200);

    // Guest opens /notifications, verifies privacy, opens booking_confirmed -> /trips/<id>.
    await page.goto("/notifications");
    const guestNotificationsRegion = page.getByRole("region", {
      name: "Your notifications",
    });
    const confirmedCard = guestNotificationsRegion.getByRole("article", {
      name: `Booking confirmed: ${listingTitle}`,
    });
    await expect(confirmedCard).toBeVisible();
    await expect(confirmedCard).toHaveAttribute("data-unread", "true");
    // privacy: notification copy must never expose full address or check-in instructions.
    await expect(confirmedCard).not.toContainText(fullAddress);
    await expect(confirmedCard).not.toContainText(checkInInstructions);

    const guestMarkReadPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/notifications\/[^/]+\/read$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await confirmedCard.getByRole("button", { name: "Open booking" }).click();
    expect((await guestMarkReadPromise).status()).toBe(200);

    await expect(page).toHaveURL(new RegExp(`/trips/${bookingId}$`));
    await expect(page.getByText(fullAddress)).toBeVisible();
    await expect(page.getByText(checkInInstructions)).toBeVisible();

    const guestBadge = page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: /^Notifications/ })
      .getByTestId("notifications-unread-badge");
    await expect(guestBadge).toHaveCount(0);

    // Verify notification is persisted as read on /notifications and both Mailpit emails arrived.
    await page.goto("/notifications");
    const confirmedCardRead = page
      .getByRole("region", { name: "Your notifications" })
      .getByRole("article", { name: `Booking confirmed: ${listingTitle}` });
    await expect(confirmedCardRead).toHaveAttribute("data-unread", "false");
    await expect(
      confirmedCardRead.getByRole("button", { name: "Mark read" }),
    ).toHaveCount(0);

    const [hostRequestMail, guestConfirmedMail] = await Promise.all([
      waitForMailpitMessageMatching(request, hostEmail, bookingId),
      waitForMailpitMessageMatching(request, guestEmail, bookingId),
    ]);
    expect(hostRequestMail.Subject).toContain(listingTitle);
    expect(guestConfirmedMail.Subject).toContain(listingTitle);
    expect(`${guestConfirmedMail.Text}\n${guestConfirmedMail.HTML}`).toContain(
      `/trips/${bookingId}`,
    );
  });

  test("New message notification, Unread filter, deep-link to conversation across Guest <-> Host switch, Mark all as read, and Mailpit email", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Clara Host ${tag}`;
    const guestName = `Mateo Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p11-t2-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p11-t2-guest-${tag}`);
    const listingTitle = `Cedar Ridge Cabin ${tag}`;
    const guestMessage = `Hi ${hostName}, is early check-in available? (${tag})`;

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
      neighborhood: "Hawthorne",
      fullAddress: `3420 SE Hawthorne Blvd ${tag}`,
      checkInInstructions: `Porch lockbox ${tag}-2100`,
    });

    // Generate 3 unread notifications for Host: booking_requested, booking_cancelled, and new_message.
    const bookingId = await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-15`,
      checkOut: `${stayMonth}-17`,
    });
    await cancelBookingViaApi(guestCtx, bookingId, "Plans changed.");
    const conversationId = await createConversationViaApi(guestCtx, listingId);
    await sendMessageViaApi(guestCtx, conversationId, guestMessage);

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, hostEmail, TEST_PASSWORD);
    await page.goto("/notifications");

    const primaryNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    const notificationsLink = primaryNav.getByRole("link", {
      name: /^Notifications/,
    });
    const headerBadge = notificationsLink.getByTestId(
      "notifications-unread-badge",
    );
    await expect(headerBadge).toHaveText("3");

    const notificationsRegion = page.getByRole("region", {
      name: "Your notifications",
    });
    const unreadFilterBtn = notificationsRegion.getByRole("button", {
      name: /^Unread\b/,
    });
    await unreadFilterBtn.click();
    await expect(unreadFilterBtn).toHaveAttribute("aria-pressed", "true");
    await expect(notificationsRegion.getByRole("article")).toHaveCount(3);

    // Open the new_message notification -> marks read and navigates directly to /inbox/<conversationId>.
    const newMessageCard = notificationsRegion.getByRole("article", {
      name: `New message from ${guestName}: ${listingTitle}`,
    });
    await expect(newMessageCard).toBeVisible();
    await expect(newMessageCard).toHaveAttribute("data-unread", "true");

    const markMessageReadPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/notifications\/[^/]+\/read$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await newMessageCard
      .getByRole("button", { name: "Open conversation" })
      .click();
    expect((await markMessageReadPromise).status()).toBe(200);

    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));
    await expect(
      page.getByRole("region", { name: "Message thread" }).getByText(guestMessage),
    ).toBeVisible();
    await expect(headerBadge).toHaveText("2");

    // Switching Guest <-> Host while viewing the conversation keeps the active thread intact.
    const toGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await toGuestPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));
    await expect(
      page.getByRole("region", { name: "Message thread" }).getByText(guestMessage),
    ).toBeVisible();

    const toHostPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Host" }).click();
    expect((await toHostPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/inbox/${conversationId}$`));

    // Return to /notifications and click Mark all as read -> badge clears immediately, Unread is empty.
    await notificationsLink.click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(headerBadge).toHaveText("2");

    const markAllPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/notifications/read-all") &&
        response.request().method() === "POST",
    );
    await notificationsRegion
      .getByRole("button", { name: "Mark all as read" })
      .click();
    expect((await markAllPromise).status()).toBe(200);

    await expect(headerBadge).toHaveCount(0);
    await expect(
      notificationsRegion.getByRole("status"),
    ).toContainText("All notifications marked as read.");

    await notificationsRegion.getByRole("button", { name: /^Unread\b/ }).click();
    await expect(
      notificationsRegion.getByRole("heading", {
        name: "No unread notifications",
      }),
    ).toBeVisible();

    // Verify Mailpit received the new_message email with deep link to the conversation.
    const messageMail = await waitForMailpitMessageMatching(
      request,
      hostEmail,
      guestMessage,
    );
    expect(messageMail.Subject).toContain(listingTitle);
    expect(`${messageMail.Text}\n${messageMail.HTML}`).toContain(
      `/inbox/${conversationId}`,
    );
  });

  test("Blocks third-party mark-read with 403 and preserves /notifications list across Guest <-> Host mode switches", async ({
    page,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Sienna Host ${tag}`;
    const guestName = `Jude Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p11-t3-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p11-t3-guest-${tag}`);
    const intruderEmail = uniqueEmail(`e2e-p11-t3-intruder-${tag}`);
    const listingTitle = `Maple Courtyard Studio ${tag}`;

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
      neighborhood: "East Austin",
      fullAddress: `1205 E 6th St ${tag}`,
      checkInInstructions: `Side gate code ${tag}-6611`,
    });

    await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-18`,
      checkOut: `${stayMonth}-20`,
    });

    const hostListResponse = await hostCtx.get("/api/v1/notifications");
    expect(hostListResponse.status()).toBe(200);
    const hostListBody =
      (await hostListResponse.json()) as NotificationListPayload;
    const hostNotification = hostListBody.notifications[0];
    expect(hostNotification).toBeDefined();
    if (!hostNotification) {
      throw new Error("Expected at least one host notification.");
    }
    const hostNotificationId = hostNotification.id;

    // Third-party account cannot read or mark another user's notification as read (403).
    const intruderReadResponse = await intruderCtx.post(
      `/api/v1/notifications/${hostNotificationId}/read`,
    );
    expect(intruderReadResponse.status()).toBe(403);
    const intruderErrorBody = (await intruderReadResponse.json()) as {
      error: { code: string };
    };
    expect(intruderErrorBody.error.code).toBe("FORBIDDEN");

    const intruderListResponse = await intruderCtx.get("/api/v1/notifications");
    expect(intruderListResponse.status()).toBe(200);
    const intruderListBody =
      (await intruderListResponse.json()) as NotificationListPayload;
    expect(
      intruderListBody.notifications.some((n) => n.id === hostNotificationId),
    ).toBe(false);

    // Switching Guest <-> Host on /notifications keeps the user on /notifications with list intact.
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, hostEmail, TEST_PASSWORD);
    await page.goto("/notifications");

    const notificationsRegion = page.getByRole("region", {
      name: "Your notifications",
    });
    const hostNotificationCard = notificationsRegion.getByRole("article", {
      name: `New booking request: ${listingTitle}`,
    });
    await expect(hostNotificationCard).toBeVisible();
    await expect(hostNotificationCard).toHaveAttribute(
      "data-notification-id",
      hostNotificationId,
    );
    await expect(hostNotificationCard).toHaveAttribute("data-unread", "true");

    const switchToGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await switchToGuestPromise).status()).toBe(200);

    await expect(page).toHaveURL(/\/notifications$/);
    await expect(
      page.getByRole("button", { name: "Switch to Host" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Primary navigation" })
        .getByRole("link", { name: "Trips" }),
    ).toBeVisible();
    await expect(hostNotificationCard).toBeVisible();

    const switchToHostPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Host" }).click();
    expect((await switchToHostPromise).status()).toBe(200);

    await expect(page).toHaveURL(/\/notifications$/);
    await expect(
      page.getByRole("button", { name: "Switch to Guest" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Primary navigation" })
        .getByRole("link", { name: "Host Hub" }),
    ).toBeVisible();
    await expect(hostNotificationCard).toBeVisible();
  });

  test("Mobile 375x812: /notifications has zero horizontal overflow and recovers from network failures via Retry", async ({
    page,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Devon Host ${tag}`;
    const guestName = `Nora Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p11-t4-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p11-t4-guest-${tag}`);
    const listingTitle = `Bayside Terrace ${tag}`;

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
      neighborhood: "North Park",
      fullAddress: `3010 University Ave ${tag}`,
      checkInInstructions: `Keypad ${tag}-4099`,
    });

    await createPendingBooking(guestCtx, {
      listingId,
      checkIn: `${stayMonth}-21`,
      checkOut: `${stayMonth}-23`,
    });

    await page.setViewportSize(MOBILE_VIEWPORT);
    await signInViaUi(page, hostEmail, TEST_PASSWORD);
    await page.goto("/notifications");

    const notificationsRegion = page.getByRole("region", {
      name: "Your notifications",
    });
    const notificationCard = notificationsRegion.getByRole("article", {
      name: `New booking request: ${listingTitle}`,
    });
    await expect(notificationCard).toBeVisible();

    const horizontalOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(horizontalOverflow).toBeLessThanOrEqual(0);

    const refreshBtn = notificationsRegion.getByRole("button", {
      name: "Refresh",
    });
    const refreshBox = await refreshBtn.boundingBox();
    expect(refreshBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);

    // Block GET /api/v1/notifications -> Refresh shows role="alert" with Retry button.
    const notificationsRoutePattern = /\/api\/v1\/notifications(\?.*)?$/;
    await page.route(notificationsRoutePattern, async (route) => {
      if (route.request().method() === "GET") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await refreshBtn.click();
    const errorAlert = notificationsRegion.getByRole("alert");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("Unable to load notifications");

    const retryBtn = errorAlert.getByRole("button", { name: "Retry" });
    const retryBox = await retryBtn.boundingBox();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);

    // Unblock route and click Retry -> error clears and notification list reloads cleanly.
    await page.unroute(notificationsRoutePattern);
    const retryResponsePromise = page.waitForResponse(
      (response) =>
        notificationsRoutePattern.test(response.url()) &&
        response.request().method() === "GET",
    );
    await retryBtn.click();
    expect((await retryResponsePromise).status()).toBe(200);
    await expect(errorAlert).toBeHidden();
    await expect(notificationCard).toBeVisible();
  });
});
