import fs from "node:fs";
import { PID_FILE } from "./constants.ts";

export default async function globalTeardown(): Promise<void> {
  if (!fs.existsSync(PID_FILE)) return;
  const pid = Number(fs.readFileSync(PID_FILE, "utf-8"));
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    // already gone
  }
  fs.rmSync(PID_FILE, { force: true });
}
