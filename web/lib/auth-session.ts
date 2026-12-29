import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, fetchCurrentUser } from "@/lib/api/auth";
import { resolveApiBaseUrl } from "@/lib/api/health";
import type { AuthUser } from "@/types/api";

export type ServerAuthSession =
  | {
      status: "authenticated";
      user: AuthUser;
    }
  | {
      status: "unauthenticated";
    }
  | {
      status: "error";
      message: string;
    };

const MAX_SESSION_COOKIE_LENGTH = 512;

export async function getServerSessionCookieHeader(): Promise<string | null> {
  // Read cookies outside any catch block so Next.js dynamic bail-out signals propagate.
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim();

  if (!sessionCookie || sessionCookie.length > MAX_SESSION_COOKIE_LENGTH) {
    return null;
  }

  // Percent-encode so malformed cookie bytes never break the outbound Cookie header.
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionCookie)}`;
}

export async function getServerAuthSession(
  apiBaseUrl?: string,
): Promise<ServerAuthSession> {
  const cookieHeader = await getServerSessionCookieHeader();

  if (!cookieHeader) {
    return { status: "unauthenticated" };
  }

  const resolvedApiBaseUrl = resolveApiBaseUrl(
    apiBaseUrl,
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  try {
    const result = await fetchCurrentUser({
      baseUrl: resolvedApiBaseUrl,
      headers: {
        Cookie: cookieHeader,
      },
      signal: AbortSignal.timeout(5_000),
    });

    if (result.ok) {
      return {
        status: "authenticated",
        user: result.data.user,
      };
    }

    if (result.kind === "api" && result.status === 401) {
      return { status: "unauthenticated" };
    }

    return {
      status: "error",
      message: result.message,
    };
  } catch {
    return {
      status: "error",
      message:
        "Unable to verify your session with the local Mini-airbnb API. Check that the server is running and try again.",
    };
  }
}
