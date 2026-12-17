process.env.NODE_ENV ??= "production";

import express, {
  type Express,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import logger from "./logger.ts";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import path from "path";
import { fileURLToPath } from "url";
import publicRoutes from "./routes/public.ts";
import adminRoutes from "./routes/admin.ts";
import healthRoutes from "./routes/health.ts";
import { httpError } from "./errors.ts";
import { resolveTrustProxy } from "./trustProxy.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Builds the Express app. No side effects: does not listen, register signal
 * handlers, or open databases (server.ts calls openDbs() before listening).
 */
export function createApp(): Express {
  const app = express();

  // Fails closed: throws if TRUST_PROXY is unset
  app.set("trust proxy", resolveTrustProxy(process.env.TRUST_PROXY));

  app.use(helmet());

  // Set up EJS
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "../views"));

  // Health check: mounted before the global limiter (has its own)
  app.use(healthRoutes);

  // Serve static files
  app.use(express.static(path.join(__dirname, "../public")));
  // Serve exercise images from data/images/exercises at /images URL path
  app.use(
    "/images",
    express.static(path.join(__dirname, "../data/images/exercises")),
  );

  // Parse JSON (still used by the admin UI until Phase 5) and URL-encoded bodies
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Per-IP limiter for write routes only (reads are unaffected)
  const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (req) => ["GET", "HEAD", "OPTIONS"].includes(req.method),
  });
  app.use(writeLimiter);

  // Set up routes
  app.use("/", publicRoutes);
  app.use("/admin", adminRoutes);

  // 404 catch-all (Express 5 would otherwise serve its built-in HTML)
  app.use((_req, _res, next) => {
    next(httpError(404, "Not found"));
  });

  // Shared error handler (4 args: Express identifies it by signature)
  app.use(
    (
      err: Error & { status?: number },
      req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (res.headersSent) return next(err);

      const isUpload = err.name === "MulterError";
      const status = isUpload ? 400 : (err.status ?? 500);
      logger.error(`${req.method} ${req.originalUrl} — ${err.message}`);

      const dev = process.env.NODE_ENV === "development";
      // Expose messages for intentional (4xx) errors; hide internals for 5xx
      const message =
        status < 500
          ? isUpload && (err as { code?: string }).code === "LIMIT_FILE_SIZE"
            ? "File too large"
            : err.message
          : dev
            ? (err.stack ?? err.message)
            : "Something went wrong.";

      // fetch() callers (completions, admin UI) ask for JSON explicitly
      if (req.accepts(["html", "json"]) === "json") {
        res.status(status).json({ error: message });
        return;
      }
      res.status(status).render("error", { status, message });
    },
  );

  return app;
}

export default createApp;
