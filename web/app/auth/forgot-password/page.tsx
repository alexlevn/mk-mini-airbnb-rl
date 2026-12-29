import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, ForgotPasswordForm } from "@/features/auth";
import { resolveApiBaseUrl } from "@/lib/api/health";

// Read runtime API_BASE_URL per request so E2E and local servers can inject ports without rebuilds.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Forgot password | Mini-airbnb",
  description: "Request password reset instructions for your local Mini-airbnb account",
};

export default function ForgotPasswordPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  return (
    <AuthShell
      title="Forgot password"
      description="Enter your account email and we will send a one-time reset code and link."
      footer={
        <div className="space-y-1">
          <p>
            Already have a reset code?{" "}
            <Link
              href="/auth/reset-password"
              className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Reset password
            </Link>
          </p>
          <p>
            Remembered your password?{" "}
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
      <ForgotPasswordForm apiBaseUrl={apiBaseUrl} />
    </AuthShell>
  );
}
