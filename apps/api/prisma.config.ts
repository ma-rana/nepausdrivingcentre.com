import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile); // values already set are kept

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: process.env.MIGRATE_DATABASE_URL ?? "postgresql://unset@127.0.0.1:1/unset" },
});
