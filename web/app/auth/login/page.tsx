import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, LoginForm } from "@/features/auth";
import { resolveApiBaseUrl } from "@/lib/api/health";

// Read runtime API_BASE_URL per request so E2E and local servers can inject ports without rebuilds.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in | Mini-airbnb",
  description: "Sign in to your local Mini-airbnb account",
};

export default function LoginPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  return (
    <AuthShell
      title="Sign in"
      description="Enter your email and password to access your Mini-airbnb session."
      footer={
        <p>
          New to Mini-airbnb?{" "}
          <Link
            href="/auth/register"
            className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Create account
          </Link>
        </p>
      }
    >
      <LoginForm apiBaseUrl={apiBaseUrl} />
    </AuthShell>
  );
}
