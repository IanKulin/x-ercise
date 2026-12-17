process.env.NODE_ENV ??= "production";

import express, { type Express } from "express";
import path from "path";
import { fileURLToPath } from "url";
import publicRoutes from "./routes/public.ts";
import adminRoutes from "./routes/admin.ts";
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

  // Set up EJS
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "../views"));

  // Serve static files
  app.use(express.static(path.join(__dirname, "../public")));
  // Serve exercise images from data/images/exercises at /images URL path
  app.use(
    "/images",
    express.static(path.join(__dirname, "../data/images/exercises")),
  );

  // Parse JSON and URL-encoded bodies
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Set up routes
  app.use("/", publicRoutes);
  app.use("/admin", adminRoutes);

  return app;
}

export default createApp;
