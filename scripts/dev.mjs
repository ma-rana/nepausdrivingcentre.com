// Starts the API, the worker and the portals together. Ctrl+C stops them all.
// With --phone it starts the app too, and other devices on the same Wi-Fi can reach the API.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { start } from "./local-db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.loadEnvFile(join(root, ".env"));
start();

const tsx = join(root, "node_modules/tsx/dist/cli.mjs");
const next = join(root, "node_modules/next/dist/bin/next");
const phone = process.argv.includes("--phone");
if (phone) process.env.API_HOST = "0.0.0.0";
const parts = [
  ["apps/api", [tsx, "watch", "src/main.ts"]],
  ["apps/api", [tsx, "watch", "src/worker.ts"]],
  ["apps/web", [next, "dev", "-p", process.env.WEB_PORT ?? "3400"]],
  ...(phone ? [["apps/mobile", [join(root, "node_modules/expo/bin/cli"), "start"]]] : []),
].map(([cwd, args]) => spawn(process.execPath, args, { cwd: join(root, cwd), stdio: "inherit" }));

const stop = () => parts.forEach((p) => p.kill());
process.on("SIGINT", stop).on("SIGTERM", stop);
for (const p of parts) p.on("exit", stop);
