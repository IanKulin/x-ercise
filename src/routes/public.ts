import express, { type Request, type Response } from "express";
import { httpError } from "../errors.ts";
import {
  dbListSetsWithCounts,
  dbGetCompletionsForUser,
  dbGetSetBySlug,
  dbGetExercisesForSet,
  dbRecordCompletion,
} from "../db.ts";
import { withCompletions } from "../completions.ts";
import type { ExerciseSet, CompletionRequestBody } from "../types.ts";

const router = express.Router();

// Home page - list all sets
router.get("/", (req: Request, res: Response) => {
  const username = req.query.username as string | undefined;

  // Query 1: all sets with exercise counts
  const setsData = dbListSetsWithCounts();

  // Query 2: all completion data for the user in one aggregated query
  const completionData = username ? dbGetCompletionsForUser(username) : [];

  const sets = withCompletions(setsData, completionData);
  res.render("home", { sets, username });
});

// Exercise runner page
router.get("/set/:slug", (req: Request, res: Response) => {
  const setRow = dbGetSetBySlug(String(req.params.slug));

  if (!setRow) {
    throw httpError(404, "Set not found");
  }

  const exerciseRows = dbGetExercisesForSet(setRow.id);

  // Transform to ExerciseSet interface for compatibility with template
  const set: ExerciseSet = {
    name: setRow.name,
    slug: setRow.slug,
    exercises: exerciseRows.map((ex) => ({
      name: ex.name,
      imageSlug: ex.image_slug || "",
      duration: ex.duration,
      description: ex.description,
    })),
  };

  res.render("set", { set });
});

// Completion endpoint
router.post(
  "/completions",
  (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      CompletionRequestBody
    >,
    res: Response,
  ) => {
    const { set_slug, username } = req.body;

    if (!set_slug || typeof set_slug !== "string") {
      throw httpError(400, "set_slug is required");
    }

    if (!dbGetSetBySlug(set_slug)) {
      throw httpError(404, "Set not found");
    }

    dbRecordCompletion(set_slug, username ?? null);
    res.status(201).json({ success: true });
  },
);

export default router;
