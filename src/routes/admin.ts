import express, { type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import logger from "../logger.ts";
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
  try {
    res.render("admin/dashboard", { sets: dbListSetsWithCounts() });
  } catch (error) {
    logger.error(`Error fetching sets: ${error}`);
    res.status(500).send("Error loading dashboard");
  }
});

// Render create set form
router.get("/sets/new", (req: Request, res: Response) => {
  res.render("admin/set-form", { set: null, mode: "create" });
});

// Render edit set form
router.get("/sets/:id/edit", (req: Request, res: Response) => {
  try {
    const set = dbGetSetWithExercises(parseInt(String(req.params.id)));
    if (!set) {
      return res.status(404).send("Set not found");
    }
    res.render("admin/set-form", { set, mode: "edit" });
  } catch (error) {
    logger.error(`Error fetching set for edit: ${error}`);
    res.status(500).send("Error loading set");
  }
});

// Get all sets (API endpoint)
router.get("/api/sets", (req: Request, res: Response) => {
  try {
    res.json(dbListSetsWithCounts());
  } catch (error) {
    logger.error(`Error fetching sets: ${error}`);
    res.status(500).json({ error: "Failed to fetch sets" });
  }
});

// Get single set with exercises (API endpoint)
router.get("/api/sets/:id", (req: Request, res: Response) => {
  try {
    const set = dbGetSetWithExercises(parseInt(String(req.params.id)));
    if (!set) {
      return res.status(404).json({ error: "Set not found" });
    }
    res.json(set);
  } catch (error) {
    logger.error(`Error fetching set: ${error}`);
    res.status(500).json({ error: "Failed to fetch set" });
  }
});

// Create new set
router.post("/sets", (req: Request, res: Response) => {
  try {
    const body = req.body as CreateSetRequest;
    const validationError = validateSetPayload(body);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const setId = dbCreateSet(body);
    logger.info(
      `Created set: ${body.name} (${body.exercises.length} exercises)`,
    );

    res.status(201).json({
      success: true,
      id: setId,
      message: "Set created successfully",
    });
  } catch (error: unknown) {
    if (isConstraintError(error)) {
      return res
        .status(400)
        .json({ error: "A set with this slug already exists" });
    }
    logger.error(`Error creating set: ${error}`);
    res.status(500).json({ error: "Failed to create set" });
  }
});

// Update existing set
router.put("/sets/:id", (req: Request, res: Response) => {
  try {
    const setId = parseInt(String(req.params.id));
    const body = req.body as CreateSetRequest;
    const validationError = validateSetPayload(body);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const result = dbUpdateSet(setId, body);
    if (!result) {
      return res.status(404).json({ error: "Set not found" });
    }

    // Clean up images that are no longer used
    const newImageSlugs = new Set(
      body.exercises.map((e) => e.imageSlug).filter(Boolean),
    );
    for (const slug of result.previousImageSlugs) {
      if (!newImageSlugs.has(slug)) {
        deleteExerciseImage(slug);
      }
    }

    logger.info(
      `Updated set: ${body.name} (${body.exercises.length} exercises)`,
    );

    res.json({
      success: true,
      message: "Set updated successfully",
    });
  } catch (error: unknown) {
    if (isConstraintError(error)) {
      return res
        .status(400)
        .json({ error: "A set with this slug already exists" });
    }
    logger.error(`Error updating set: ${error}`);
    res.status(500).json({ error: "Failed to update set" });
  }
});

// Export set as JSON
router.get("/sets/:id/export", (req: Request, res: Response) => {
  try {
    const set = dbGetSetById(parseInt(String(req.params.id)));
    if (!set) {
      return res.status(404).json({ error: "Set not found" });
    }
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
  } catch (error) {
    logger.error(`Error exporting set: ${error}`);
    res.status(500).json({ error: "Failed to export set" });
  }
});

// Import set from JSON
router.post(
  "/sets/import",
  jsonUpload.single("setFile"),
  (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).send("No file uploaded");
      }

      const fileContent = fs.readFileSync(req.file.path, "utf-8");
      let importData;

      try {
        importData = JSON.parse(fileContent);
      } catch {
        fs.unlinkSync(req.file.path); // Clean up temp file
        return res.status(400).send("Invalid JSON file");
      }

      const validation = validateImportData(importData);
      if (!validation.valid) {
        fs.unlinkSync(req.file.path); // Clean up temp file
        return res.status(400).send(`Invalid JSON: ${validation.error}`);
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

      fs.unlinkSync(req.file.path);

      logger.info(`Imported set: ${importData.name} as ${finalSlug}`);

      res.redirect(`/admin?imported=true&slug=${finalSlug}`);
    } catch (error: unknown) {
      logger.error(`Import error: ${error}`);
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).send("Import failed: " + message);
    }
  },
);

// Delete set
router.delete("/sets/:id", (req: Request, res: Response) => {
  try {
    const setId = parseInt(String(req.params.id));
    const result = dbDeleteSet(setId);

    if (!result) {
      return res.status(404).json({ error: "Set not found" });
    }

    for (const slug of result.imageSlugs) {
      deleteExerciseImage(slug);
    }

    logger.info(`Deleted set ID: ${setId}`);

    res.json({
      success: true,
      message: "Set deleted successfully",
    });
  } catch (error) {
    logger.error(`Error deleting set: ${error}`);
    res.status(500).json({ error: "Failed to delete set" });
  }
});

// Upload exercise image
router.post(
  "/exercises/upload",
  upload.single("image"),
  (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const imageSlug = req.body.imageSlug;

      if (!imageSlug || !isValidImageSlug(imageSlug)) {
        // Delete the temp file
        fs.unlinkSync(req.file.path);
        return res.status(400).json({ error: "Valid imageSlug is required" });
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
    } catch (error) {
      logger.error(`Error uploading image: ${error}`);
      res.status(500).json({ error: "Failed to upload image" });
    }
  },
);

export default router;
