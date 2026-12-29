import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Next.js 16 blocks /_next dev resources on 127.0.0.1 unless explicitly allowed (used by Playwright E2E).
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
