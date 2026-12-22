import { existsSync } from "node:fs";
import type { NextConfig } from "next";

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default {
  transpilePackages: ["@lms/shared"],
  poweredByHeader: false,
  allowedDevOrigins: ["*.nepaus.localhost", "*.demo.localhost"],
} satisfies NextConfig;
