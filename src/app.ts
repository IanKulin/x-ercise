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
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import publicRoutes from "./routes/public.ts";
import adminRoutes from "./routes/admin.ts";
import healthRoutes from "./routes/health.ts";
import { httpError } from "./errors.ts";
import { getImagesDir } from "./paths.ts";
import { resolveTrustProxy } from "./trustProxy.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STYLESHEETS = ["common", "style", "admin"] as const;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Content hash of each stylesheet, computed once at boot for cache busting. */
function hashStylesheets(publicDir: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const name of STYLESHEETS) {
    const content = fs.readFileSync(path.join(publicDir, "css", `${name}.css`));
    hashes[name] = crypto
      .createHash("sha256")
      .update(content)
      .digest("hex")
      .slice(0, 10);
  }
  return hashes;
}

/**
 * Builds the Express app. No side effects: does not listen, register signal
 * handlers, or open databases (server.ts calls openDbs() before listening).
 */
export function createApp(): Express {
  const app = express();

  // Fails closed: throws if TRUST_PROXY is unset
  app.set("trust proxy", resolveTrustProxy(process.env.TRUST_PROXY));

  // Secure by default. ALLOW_HTTP=1 is for plain-HTTP deployments (e.g. a LAN
  // host with no TLS): the default CSP's upgrade-insecure-requests would make
  // browsers rewrite same-origin links and assets to https:// and fail.
  app.use(
    process.env.ALLOW_HTTP === "1"
      ? helmet({
          contentSecurityPolicy: {
            directives: { "upgrade-insecure-requests": null },
          },
          strictTransportSecurity: false,
        })
      : helmet(),
  );

  // Set up EJS
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "../views"));

  // Health check: mounted before the global limiter (has its own)
  app.use(healthRoutes);

  // Stylesheets: hashed at boot (?v=<hash> in views/partials/head.ejs) so they
  // can be cached for a year. Registered before express.static.
  const publicDir = path.join(__dirname, "../public");
  app.locals.cssHash = hashStylesheets(publicDir);
  for (const name of STYLESHEETS) {
    app.get(`/css/${name}.css`, (_req, res) => {
      res.sendFile(path.join(publicDir, "css", `${name}.css`), {
        maxAge: ONE_YEAR_MS,
        immutable: true,
      });
    });
  }

  // Serve static files
  app.use(express.static(publicDir));
  // Serve exercise images from ${DB_DIR}/images/exercises at /images
  app.use("/images", express.static(getImagesDir()));

  // Form bodies (multipart is handled per-route by multer)
  app.use(express.urlencoded({ extended: true }));

  // Shared template locals; pages override `title` via the head partial
  app.use((req, res, next) => {
    res.locals.title = "X-ercise";
    res.locals.currentPath = req.path;
    next();
  });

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

      // fetch() callers (completions) ask for JSON explicitly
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
