// A PostgreSQL just for this project, in .local/pg on port 5434. It never touches another server.
// Uses the PostgreSQL programs already installed on this computer (set PG_BIN if they are not found).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = join(root, ".local", "pg");
const exe = process.platform === "win32" ? ".exe" : "";
export const PORT = 5434;
export const SUPERUSER_URL = process.env.SUPERUSER_URL ?? `postgresql://postgres@127.0.0.1:${PORT}/postgres`;

function program(name) {
  const base = process.platform === "win32" ? "C:/Program Files/PostgreSQL" : "/usr/lib/postgresql";
  const found = existsSync(base)
    ? readdirSync(base).filter((v) => /^\d+$/.test(v)).sort((a, b) => b - a).map((v) => join(base, v, "bin"))
    : [];
  const dir = [process.env.PG_BIN, ...found].find((d) => d && existsSync(join(d, name + exe)));
  if (!dir) throw new Error("PostgreSQL 17 programs not found. Install PostgreSQL or set PG_BIN.");
  return join(dir, name + exe);
}

const running = () => spawnSync(program("pg_ctl"), ["-D", data, "status"]).status === 0;

export function start() {
  if (process.env.SUPERUSER_URL) return; // CI brings its own server
  if (!existsSync(join(data, "PG_VERSION"))) {
    mkdirSync(data, { recursive: true });
    // Only this computer can connect (127.0.0.1), so no password is needed for the local superuser.
    execFileSync(program("initdb"), ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8"], { stdio: "ignore" });
  }
  if (!running()) {
    execFileSync(
      program("pg_ctl"),
      ["-D", data, "-l", join(root, ".local", "pg.log"), "-w", "-o", `-p ${PORT} -c listen_addresses=127.0.0.1`, "start"],
      { stdio: "ignore" },
    );
  }
  console.log(`PostgreSQL is running on 127.0.0.1:${PORT}`);
}

export function stop() {
  if (existsSync(data) && running()) execFileSync(program("pg_ctl"), ["-D", data, "-m", "fast", "stop"], { stdio: "ignore" });
  console.log("PostgreSQL is stopped");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) (process.argv[2] === "stop" ? stop : start)();
