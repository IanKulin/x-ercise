import type { Server } from "http";
import logger from "./logger.ts";
import { createApp } from "./app.ts";
import { openDbs, closeDbs } from "./db.ts";

const port = Number(process.env.PORT) || 3000;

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
  } else {
    logger.error(`Server error: ${err}`);
  }
  process.exit(1);
});

// TODO(phase 4): shuttingDown guard, closeIdleConnections, forced-exit timer
const shutdown = (): void => {
  logger.info("Shutting down server...");
  server.close(() => {
    logger.info("Server shut down.");
    closeDbs();
    logger.info("Database connection closed.");
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
