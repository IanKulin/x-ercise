import type { Server } from "http";
import logger from "./logger.ts";
import { createApp } from "./app.ts";
import { openDbs, closeDbs } from "./db.ts";

// Best-effort DB close on fatal exit: checkpoints the WAL so we don't leave a
// large -wal file behind. Guarded because the process is already in a bad state.
function closeDbsSafely(): void {
  try {
    closeDbs();
  } catch (err) {
    logger.error(
      `Failed to close databases on exit: ${(err as Error).message}`,
    );
  }
}

// Registered before any async work. Exit 1 so Docker restarts the container.
process.on("unhandledRejection", (reason) => {
  logger.error(`Unhandled rejection: ${reason}`);
  closeDbsSafely();
  process.exit(1);
});

process.on("uncaughtException", (err) => {
  logger.error(`Uncaught exception: ${err.stack ?? err.message}`);
  closeDbsSafely();
  process.exit(1);
});

const port = Number(process.env.PORT) || 3000;
// Just under Docker's default 10s stop grace period so our forced exit beats SIGKILL.
const SHUTDOWN_TIMEOUT_MS = 9_000;

const app = createApp(); // fails closed on missing TRUST_PROXY, before touching the DB
openDbs();

const server: Server = app.listen(port, () => {
  logger.info(`X-ercise app listening at http://localhost:${port}`);
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    logger.error(
      `Port ${port} is already in use. Another instance may be running.`,
    );
    logger.error(`Run "lsof -i :${port}" to find the process.`);
    closeDbsSafely();
    process.exit(1);
  }
  throw err;
});

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return; // ignore a second signal while already draining
  shuttingDown = true;

  logger.info(`${signal} received, shutting down`);

  server.close(() => {
    closeDbsSafely();
    logger.info("Server shut down, database closed.");
    process.exit(0);
  });

  // Drop idle keep-alive sockets so they don't hold close() open.
  server.closeIdleConnections();

  // Bound the wait: force exit if in-flight requests don't drain in time.
  setTimeout(() => {
    logger.error("Shutdown timed out, forcing exit");
    closeDbsSafely();
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
