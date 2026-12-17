import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { E2E_PORT, E2E_DB_DIR, PID_FILE } from "./constants.ts";

const STARTUP_DEADLINE_MS = 15_000;

async function waitForHealth(url: string, child: { exitCode: number | null }) {
  const deadline = Date.now() + STARTUP_DEADLINE_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(
    `Server did not become healthy within ${STARTUP_DEADLINE_MS}ms`,
  );
}

export default async function globalSetup(): Promise<void> {
  // Wipe first, then spawn: the app must open the fresh DB, not an unlinked one
  fs.rmSync(E2E_DB_DIR, { recursive: true, force: true });
  fs.mkdirSync(E2E_DB_DIR, { recursive: true });

  const logPath = path.join(E2E_DB_DIR, "server.log");
  const log = fs.openSync(logPath, "w");

  const child = spawn(
    process.execPath,
    ["--env-file-if-exists=.env", "src/server.ts"],
    {
      env: {
        ...process.env,
        PORT: String(E2E_PORT),
        DB_DIR: E2E_DB_DIR,
        TRUST_PROXY: "0",
      },
      stdio: ["ignore", log, log],
      detached: true,
    },
  );
  child.unref();

  fs.writeFileSync(PID_FILE, String(child.pid));

  try {
    await waitForHealth(`http://localhost:${E2E_PORT}/health`, child);
  } catch (err) {
    if (child.pid) process.kill(child.pid);
    throw new Error(
      `${(err as Error).message}\n--- server log ---\n${fs.readFileSync(logPath, "utf-8")}`,
      { cause: err },
    );
  }
}
