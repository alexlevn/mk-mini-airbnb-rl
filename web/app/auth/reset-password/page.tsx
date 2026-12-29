import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, ResetPasswordForm } from "@/features/auth";
import { resolveApiBaseUrl } from "@/lib/api/health";

// Read runtime API_BASE_URL and ?token= per request so reset links work without caching.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reset password | Mini-airbnb",
  description: "Set a new password using your one-time Mini-airbnb reset code",
};

interface ResetPasswordPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function extractInitialToken(
  rawToken: string | string[] | undefined,
): string {
  if (typeof rawToken === "string") {
    return rawToken.trim();
  }
  if (Array.isArray(rawToken) && typeof rawToken[0] === "string") {
    return rawToken[0].trim();
  }
  return "";
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const resolvedSearchParams = await searchParams;
  const initialToken = extractInitialToken(resolvedSearchParams.token);
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  return (
    <AuthShell
      title="Reset password"
      description="Enter your one-time reset code and choose a new password for your account."
      footer={
        <div className="space-y-1">
          <p>
            Need a new reset code?{" "}
            <Link
              href="/auth/forgot-password"
              className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Request instructions
            </Link>
          </p>
          <p>
            Ready to sign in?{" "}
            <Link
              href="/auth/login"
              className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Sign in
            </Link>
          </p>
        </div>
      }
    >
      <ResetPasswordForm apiBaseUrl={apiBaseUrl} initialToken={initialToken} />
    </AuthShell>
  );
}
