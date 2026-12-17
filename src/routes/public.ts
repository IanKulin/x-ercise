import express, { type Request, type Response } from "express";
import { httpError } from "../errors.ts";
import {
  dbListSetsWithCounts,
  dbGetCompletionsForUser,
  dbGetSetBySlug,
  dbGetExercisesForSet,
  dbRecordCompletion,
} from "../db.ts";
import type {
  ExerciseSet,
  CompletionData,
  SetWithCompletions,
  CompletionRequestBody,
} from "../types.ts";

const router = express.Router();

// Home page - list all sets
router.get("/", (req: Request, res: Response) => {
  const username = req.query.username as string | undefined;

  // Query 1: all sets with exercise counts
  const setsData = dbListSetsWithCounts();

  // Transform to ExerciseSet format (without loading all exercises)
  const exerciseSets: ExerciseSet[] = setsData.map((setRow) => ({
    name: setRow.name,
    slug: setRow.slug,
    exercises: [], // We don't need full exercises for home page
  }));

  // No username: no completion data to look up
  if (!username) {
    const setsWithCompletions: SetWithCompletions[] = exerciseSets.map(
      (set) => ({
        ...set,
        completions: 0,
        last_completed_at: null,
      }),
    );
    return res.render("home", { sets: setsWithCompletions, username });
  }

  // Query 2: all completion data for the user in one aggregated query
  const completionData = dbGetCompletionsForUser(username);

  // Build lookup map for O(1) access during set mapping
  const completionsMap = new Map<string, CompletionData>(
    completionData.map((row) => [row.set_slug, row]),
  );

  // Map over exercise sets and enrich with completion data
  const setsWithCompletions: SetWithCompletions[] = exerciseSets.map((set) => {
    const completion = completionsMap.get(set.slug);

    return {
      ...set,
      completions: completion ? completion.completions : 0,
      last_completed_at:
        completion && completion.last_completed_at
          ? new Date(completion.last_completed_at).toLocaleDateString("en-AU")
          : null,
    };
  });

  res.render("home", { sets: setsWithCompletions, username });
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

    if (!set_slug) {
      throw httpError(400, "set_slug is required");
    }

    dbRecordCompletion(set_slug, username ?? null);
    res.status(201).json({ success: true });
  },
);

export default router;
