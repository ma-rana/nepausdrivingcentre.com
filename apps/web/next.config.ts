import { existsSync } from "node:fs";
import type { NextConfig } from "next";

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default {
  transpilePackages: ["@lms/shared"],
  poweredByHeader: false,
  // Nginx sends these too. Here they also count where the app runs without it.
  headers: async () => [{ source: "/:path*", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Referrer-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ] }],
  allowedDevOrigins: ["*.nepaus.localhost", "*.demo.localhost", `*.${process.env.PLATFORM_DOMAIN ?? "topsolves.com"}`],
} satisfies NextConfig;
