import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { pingAppDb } from "../db.ts";

const healthRouter = Router();

// Dedicated limiter so monitors polling /health don't consume the global budget
const healthLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

healthRouter.get("/health", healthLimiter, (_req, res) => {
  const database_okay = pingAppDb();
  res.status(database_okay ? 200 : 503).json({ app_okay: true, database_okay });
});

export default healthRouter;
