import express, { type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import logger from "../logger.ts";
import { httpError } from "../errors.ts";
import {
  dbListSetsWithCounts,
  dbGetSetById,
  dbGetSetWithExercises,
  dbGetExercisesForSet,
  dbSlugExists,
  dbCreateSet,
  dbUpdateSet,
  dbDeleteSet,
  type ExerciseInput,
} from "../db.ts";
import {
  upload,
  jsonUpload,
  isValidImageSlug,
  deleteExerciseImage,
} from "../middleware/upload.ts";
import type { CreateSetRequest } from "../types.ts";

/**
 * Validates a slug format (lowercase alphanumeric with hyphens)
 */
function isValidSlug(slug: string): boolean {
  return /^[a-z0-9-]+$/.test(slug);
}

/**
 * Validates import data structure
 */
function validateImportData(data: unknown): { valid: boolean; error?: string } {
  // Check required fields
  if (!data || typeof data !== "object") {
    return { valid: false, error: "Data must be an object" };
  }

  // Type assertion after checking it's an object
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obj = data as any;

  if (!obj.name || typeof obj.name !== "string") {
    return { valid: false, error: 'Missing or invalid "name"' };
  }

  if (!obj.slug || typeof obj.slug !== "string") {
    return { valid: false, error: 'Missing or invalid "slug"' };
  }

  if (!Array.isArray(obj.exercises) || obj.exercises.length === 0) {
    return { valid: false, error: 'Missing or empty "exercises" array' };
  }

  // Validate slug format
  if (!isValidSlug(obj.slug)) {
    return {
      valid: false,
      error: "Slug must be lowercase alphanumeric with hyphens",
    };
  }

  // Validate each exercise
  for (let i = 0; i < obj.exercises.length; i++) {
    const ex = obj.exercises[i];

    if (!ex.name || typeof ex.name !== "string") {
      return {
        valid: false,
        error: `Exercise ${i}: missing or invalid "name"`,
      };
    }

    if (
      typeof ex.duration !== "number" ||
      ex.duration < 1 ||
      ex.duration > 3600
    ) {
      return {
        valid: false,
        error: `Exercise ${i}: duration must be 1-3600 seconds`,
      };
    }

    if (!ex.description || typeof ex.description !== "string") {
      return {
        valid: false,
        error: `Exercise ${i}: missing or invalid "description"`,
      };
    }

    if (ex.imageSlug && typeof ex.imageSlug === "string") {
      if (!isValidImageSlug(ex.imageSlug)) {
        return {
          valid: false,
          error: `Exercise ${i}: invalid imageSlug format`,
        };
      }
    }

    if (ex.position !== undefined && typeof ex.position !== "number") {
      return {
        valid: false,
        error: `Exercise ${i}: position must be a number`,
      };
    }
  }

  return { valid: true };
}

const router = express.Router();

/** Validates the create/update payload; returns an error message or null. */
function validateSetPayload(body: CreateSetRequest): string | null {
  const { name, slug, exercises } = body;
  if (!name || !slug) return "Name and slug are required";
  if (!isValidSlug(slug)) {
    return "Invalid slug format. Use lowercase letters, numbers, and hyphens only";
  }
  if (!exercises || !Array.isArray(exercises) || exercises.length === 0) {
    return "At least one exercise is required";
  }
  for (const exercise of exercises) {
    if (!exercise.name || !exercise.duration || !exercise.description) {
      return "Each exercise must have name, duration, and description";
    }
    if (exercise.duration <= 0 || exercise.duration > 3600) {
      return "Duration must be between 1 and 3600 seconds";
    }
    if (exercise.imageSlug && !isValidImageSlug(exercise.imageSlug)) {
      return "Invalid image slug format";
    }
  }
  return null;
}

function isConstraintError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE"
  );
}

// Admin dashboard - list all sets
router.get("/", (req: Request, res: Response) => {
  res.render("admin/dashboard", { sets: dbListSetsWithCounts() });
});

// Render create set form
router.get("/sets/new", (req: Request, res: Response) => {
  res.render("admin/set-form", { set: null, mode: "create" });
});

// Render edit set form
router.get("/sets/:id/edit", (req: Request, res: Response) => {
  const set = dbGetSetWithExercises(parseInt(String(req.params.id)));
  if (!set) throw httpError(404, "Set not found");
  res.render("admin/set-form", { set, mode: "edit" });
});

// Get all sets (API endpoint)
router.get("/api/sets", (req: Request, res: Response) => {
  res.json(dbListSetsWithCounts());
});

// Get single set with exercises (API endpoint)
router.get("/api/sets/:id", (req: Request, res: Response) => {
  const set = dbGetSetWithExercises(parseInt(String(req.params.id)));
  if (!set) throw httpError(404, "Set not found");
  res.json(set);
});

// Create new set
router.post("/sets", (req: Request, res: Response) => {
  const body = req.body as CreateSetRequest;
  const validationError = validateSetPayload(body);
  if (validationError) throw httpError(400, validationError);

  let setId: number;
  try {
    setId = dbCreateSet(body);
  } catch (error) {
    if (isConstraintError(error)) {
      throw httpError(400, "A set with this slug already exists");
    }
    throw error;
  }
  logger.info(`Created set: ${body.name} (${body.exercises.length} exercises)`);

  res.status(201).json({
    success: true,
    id: setId,
    message: "Set created successfully",
  });
});

// Update existing set
router.put("/sets/:id", (req: Request, res: Response) => {
  const setId = parseInt(String(req.params.id));
  const body = req.body as CreateSetRequest;
  const validationError = validateSetPayload(body);
  if (validationError) throw httpError(400, validationError);

  let result;
  try {
    result = dbUpdateSet(setId, body);
  } catch (error) {
    if (isConstraintError(error)) {
      throw httpError(400, "A set with this slug already exists");
    }
    throw error;
  }
  if (!result) throw httpError(404, "Set not found");
  // Clean up images that are no longer used
  const newImageSlugs = new Set(
    body.exercises.map((e) => e.imageSlug).filter(Boolean),
  );
  for (const slug of result.previousImageSlugs) {
    if (!newImageSlugs.has(slug)) {
      deleteExerciseImage(slug);
    }
  }

  logger.info(`Updated set: ${body.name} (${body.exercises.length} exercises)`);

  res.json({
    success: true,
    message: "Set updated successfully",
  });
});

// Export set as JSON
router.get("/sets/:id/export", (req: Request, res: Response) => {
  const set = dbGetSetById(parseInt(String(req.params.id)));
  if (!set) throw httpError(404, "Set not found");
  const exercises = dbGetExercisesForSet(set.id);

  // Transform to export format (exclude DB-specific fields)
  const exportData = {
    name: set.name,
    slug: set.slug,
    exercises: exercises.map((ex) => ({
      name: ex.name,
      imageSlug: ex.image_slug || undefined,
      duration: ex.duration,
      description: ex.description,
      position: ex.position,
    })),
  };

  res.setHeader("Content-Type", "application/json");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${set.slug}.json"`,
  );
  res.json(exportData);
});

// Import set from JSON
router.post(
  "/sets/import",
  jsonUpload.single("setFile"),
  (req: Request, res: Response) => {
    if (!req.file) throw httpError(400, "No file uploaded");
    const tempPath = req.file.path;

    try {
      let importData;
      try {
        importData = JSON.parse(fs.readFileSync(tempPath, "utf-8"));
      } catch {
        throw httpError(400, "Invalid JSON file");
      }

      const validation = validateImportData(importData);
      if (!validation.valid) {
        throw httpError(400, `Invalid JSON: ${validation.error}`);
      }

      // Check for slug conflict and auto-increment if needed
      let finalSlug = importData.slug;
      if (dbSlugExists(finalSlug)) {
        let counter = 1;
        while (dbSlugExists(`${importData.slug}-${counter}`)) {
          counter++;
        }
        finalSlug = `${importData.slug}-${counter}`;
      }

      dbCreateSet({
        name: importData.name,
        slug: finalSlug,
        exercises: importData.exercises.map(
          (
            ex: Omit<ExerciseInput, "position"> & { position?: number },
            i: number,
          ) => ({
            ...ex,
            position: ex.position ?? i,
          }),
        ),
      });

      logger.info(`Imported set: ${importData.name} as ${finalSlug}`);

      res.redirect(`/admin?imported=true&slug=${finalSlug}`);
    } finally {
      fs.rmSync(tempPath, { force: true }); // always clean up the temp file
    }
  },
);

// Delete set
router.delete("/sets/:id", (req: Request, res: Response) => {
  const setId = parseInt(String(req.params.id));
  const result = dbDeleteSet(setId);

  if (!result) throw httpError(404, "Set not found");

  for (const slug of result.imageSlugs) {
    deleteExerciseImage(slug);
  }

  logger.info(`Deleted set ID: ${setId}`);

  res.json({
    success: true,
    message: "Set deleted successfully",
  });
});

// Upload exercise image
router.post(
  "/exercises/upload",
  upload.single("image"),
  (req: Request, res: Response) => {
    if (!req.file) throw httpError(400, "No file uploaded");

    const imageSlug = req.body.imageSlug;

    if (!imageSlug || !isValidImageSlug(imageSlug)) {
      // Delete the temp file
      fs.unlinkSync(req.file.path);
      throw httpError(400, "Valid imageSlug is required");
    }

    // Rename file from temp name to proper imageSlug name
    const ext = path.extname(req.file.filename);
    const newFilename = `${imageSlug}${ext}`;
    const oldPath = req.file.path;
    const newPath = path.join(path.dirname(oldPath), newFilename);

    // Delete old file with same imageSlug if it exists
    deleteExerciseImage(imageSlug);

    // Rename temp file to proper name
    fs.renameSync(oldPath, newPath);

    logger.info(`Uploaded exercise image: ${newFilename}`);

    res.json({
      success: true,
      filename: newFilename,
      path: `/images/${newFilename}`,
      imageSlug: imageSlug,
    });
  },
);

export default router;
