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
import type { ExerciseRow } from "../types.ts";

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

interface ParsedExercise {
  name: string;
  duration: number;
  imageSlug: string;
  description: string;
  file?: Express.Multer.File;
}

interface ParsedSetForm {
  name: string;
  slug: string;
  exercises: ParsedExercise[];
}

function formString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Parses the multipart set form: `name`, `slug`, `exercises[i][name|duration|
 * imageSlug|description]` text fields and `exercises[i][image]` file fields.
 * Gaps in the indices are tolerated; exercises keep their index order.
 */
function parseSetForm(req: Request): ParsedSetForm {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawExercises =
    body.exercises && typeof body.exercises === "object"
      ? Object.entries(body.exercises as Record<string, unknown>)
      : [];

  const filesByIndex = new Map<string, Express.Multer.File>();
  for (const file of (req.files as Express.Multer.File[] | undefined) ?? []) {
    const match = /^exercises\[(\d+)\]\[image\]$/.exec(file.fieldname);
    if (match?.[1] !== undefined) filesByIndex.set(match[1], file);
  }

  const exercises = rawExercises
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([index, raw]) => {
      const fields = (raw ?? {}) as Record<string, unknown>;
      const name = formString(fields.name);
      const file = filesByIndex.get(index);
      let imageSlug = formString(fields.imageSlug);
      // An uploaded image with no slug gets one derived from the name
      if (file && !imageSlug) imageSlug = slugify(name);
      return {
        name,
        duration: Number(formString(fields.duration)),
        imageSlug,
        description: formString(fields.description),
        file,
      };
    });

  return {
    name: formString(body.name),
    slug: formString(body.slug),
    exercises,
  };
}

/** Validates the parsed form; returns an error message or null. */
function validateSetForm(form: ParsedSetForm): string | null {
  if (!form.name || !form.slug) return "Name and slug are required";
  if (!isValidSlug(form.slug)) {
    return "Invalid slug format. Use lowercase letters, numbers, and hyphens only";
  }
  if (form.exercises.length === 0) return "At least one exercise is required";
  for (const exercise of form.exercises) {
    if (!exercise.name || !exercise.duration || !exercise.description) {
      return "Each exercise must have name, duration, and description";
    }
    if (
      !Number.isInteger(exercise.duration) ||
      exercise.duration < 1 ||
      exercise.duration > 3600
    ) {
      return "Duration must be between 1 and 3600 seconds";
    }
    if (exercise.file && !exercise.imageSlug) {
      return "An image slug is required to upload an image";
    }
    if (exercise.imageSlug && !isValidImageSlug(exercise.imageSlug)) {
      return "Invalid image slug format";
    }
  }
  return null;
}

/** Shapes the submitted form like a stored set, so the form can be re-rendered. */
function formToViewSet(form: ParsedSetForm, id?: number) {
  return {
    id,
    name: form.name,
    slug: form.slug,
    exercises: form.exercises.map(
      (e) =>
        ({
          name: e.name,
          duration: Number.isNaN(e.duration) ? "" : e.duration,
          image_slug: e.imageSlug,
          description: e.description,
        }) as unknown as ExerciseRow,
    ),
  };
}

/** Removes any multer temp files still on disk (renamed ones are already gone). */
function removeTempFiles(req: Request): void {
  for (const file of (req.files as Express.Multer.File[] | undefined) ?? []) {
    fs.rmSync(file.path, { force: true });
  }
}

function isConstraintError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE"
  );
}

/** Moves an uploaded temp file to its final `<imageSlug>.<ext>` name. */
function storeExerciseImage(exercise: ParsedExercise): void {
  const file = exercise.file;
  if (!file) return;
  const newFilename = `${exercise.imageSlug}${path.extname(file.filename)}`;
  // Replace any existing image for this slug (possibly with another extension)
  deleteExerciseImage(exercise.imageSlug);
  fs.renameSync(file.path, path.join(path.dirname(file.path), newFilename));
  logger.info(`Uploaded exercise image: ${newFilename}`);
}

const NOTICES: Record<string, string> = {
  created: "Set created.",
  updated: "Set updated.",
  deleted: "Set deleted.",
};

// Admin dashboard - list all sets
router.get("/", (req: Request, res: Response) => {
  let notice: string | null = null;
  if (typeof req.query.saved === "string") {
    notice = NOTICES[req.query.saved] ?? null;
  } else if (req.query.imported === "true") {
    notice = `Set imported as "${String(req.query.slug ?? "")}".`;
  }
  res.render("admin/dashboard", { sets: dbListSetsWithCounts(), notice });
});

// Render create set form
router.get("/sets/new", (req: Request, res: Response) => {
  res.render("admin/set-form", { set: null, mode: "create", error: null });
});

// Render edit set form
router.get("/sets/:id/edit", (req: Request, res: Response) => {
  const set = dbGetSetWithExercises(parseInt(String(req.params.id)));
  if (!set) throw httpError(404, "Set not found");
  res.render("admin/set-form", { set, mode: "edit", error: null });
});

/**
 * Shared create/update handler. Validation failures re-render the form with
 * the user's input preserved; success redirects (Post/Redirect/Get).
 */
function saveSet(req: Request, res: Response, setId?: number): void {
  const mode = setId === undefined ? "create" : "edit";
  const form = parseSetForm(req);

  const fail = (error: string) => {
    removeTempFiles(req);
    res.status(400).render("admin/set-form", {
      set: formToViewSet(form, setId),
      mode,
      error,
    });
  };

  const validationError = validateSetForm(form);
  if (validationError) return fail(validationError);

  const input = {
    name: form.name,
    slug: form.slug,
    exercises: form.exercises.map((e, position) => ({
      name: e.name,
      duration: e.duration,
      description: e.description,
      imageSlug: e.imageSlug || null,
      position,
    })),
  };

  try {
    if (setId === undefined) {
      dbCreateSet(input);
      logger.info(
        `Created set: ${form.name} (${form.exercises.length} exercises)`,
      );
    } else {
      const result = dbUpdateSet(setId, input);
      if (!result) {
        removeTempFiles(req);
        throw httpError(404, "Set not found");
      }
      // Clean up images that are no longer used
      const kept = new Set(form.exercises.map((e) => e.imageSlug));
      for (const slug of result.previousImageSlugs) {
        if (!kept.has(slug)) deleteExerciseImage(slug);
      }
      logger.info(
        `Updated set: ${form.name} (${form.exercises.length} exercises)`,
      );
    }
  } catch (error) {
    if (isConstraintError(error)) {
      return fail("A set with this slug already exists");
    }
    removeTempFiles(req);
    throw error;
  }

  try {
    form.exercises.forEach(storeExerciseImage);
  } finally {
    removeTempFiles(req);
  }

  res.redirect(`/admin?saved=${setId === undefined ? "created" : "updated"}`);
}

// Create new set (multipart form: fields plus per-exercise image files)
// TODO(auth): add CSRF protection to this form handler once sessions exist
router.post("/sets", upload.any(), (req: Request, res: Response) => {
  saveSet(req, res);
});

// Import set from JSON (must be registered before the "/sets/:id" route)
// TODO(auth): add CSRF protection to this form handler once sessions exist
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

// Update existing set
// TODO(auth): add CSRF protection to this form handler once sessions exist
router.post("/sets/:id", upload.any(), (req: Request, res: Response) => {
  const setId = parseInt(String(req.params.id));
  if (Number.isNaN(setId) || !dbGetSetById(setId)) {
    removeTempFiles(req);
    throw httpError(404, "Set not found");
  }
  saveSet(req, res, setId);
});

// Delete set
// TODO(auth): add CSRF protection to this form handler once sessions exist
router.post("/sets/:id/delete", (req: Request, res: Response) => {
  const setId = parseInt(String(req.params.id));
  const result = dbDeleteSet(setId);

  if (!result) throw httpError(404, "Set not found");

  for (const slug of result.imageSlugs) {
    deleteExerciseImage(slug);
  }

  logger.info(`Deleted set ID: ${setId}`);

  res.redirect("/admin?saved=deleted");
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

export default router;
