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

export async function getServerAuthSession(
  apiBaseUrl?: string,
): Promise<ServerAuthSession> {
  // Read cookies outside any catch block so Next.js dynamic bail-out signals propagate.
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim();

  if (!sessionCookie) {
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
        Cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}`,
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
