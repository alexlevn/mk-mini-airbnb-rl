import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, RegisterForm } from "@/features/auth";
import { resolveApiBaseUrl } from "@/lib/api/health";

// Read runtime API_BASE_URL per request so E2E and local servers can inject ports without rebuilds.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create account | Mini-airbnb",
  description: "Create a local Mini-airbnb account",
};

export default function RegisterPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  return (
    <AuthShell
      title="Create account"
      description="Register with your email and password to start booking stays or hosting listings."
      footer={
        <p>
          Already have an account?{" "}
          <Link
            href="/auth/login"
            className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Sign in
          </Link>
        </p>
      }
    >
      <RegisterForm apiBaseUrl={apiBaseUrl} />
    </AuthShell>
  );
}
