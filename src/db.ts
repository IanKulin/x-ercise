import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import logger from "./logger.ts";
import type {
  CompletionData,
  ExerciseRow,
  ExerciseSetRow,
  ExerciseSetWithExercises,
} from "./types.ts";

const LEGACY_DB_NAME = "x-ercise.db";
const DB_NAME = "app.db";

export let appDb: Database.Database;

export interface ExerciseInput {
  name: string;
  imageSlug?: string | null;
  duration: number;
  description: string;
  position: number;
}

export interface SetInput {
  name: string;
  slug: string;
  exercises: ExerciseInput[];
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    set_slug TEXT NOT NULL,
    username TEXT,
    completed_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exercise_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sets_slug ON exercise_sets(slug);

  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    set_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    image_slug TEXT,
    duration INTEGER NOT NULL,
    description TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (set_id) REFERENCES exercise_sets(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_exercises_set_id ON exercises(set_id);
  CREATE INDEX IF NOT EXISTS idx_exercises_position ON exercises(set_id, position);
`;

/**
 * One-time migration: rename the pre-playbook database (x-ercise.db plus its
 * -wal/-shm sidecars) to app.db, if app.db doesn't exist yet.
 */
function migrateLegacyDb(dbDir: string): void {
  const legacy = path.join(dbDir, LEGACY_DB_NAME);
  const current = path.join(dbDir, DB_NAME);
  if (!fs.existsSync(legacy) || fs.existsSync(current)) return;

  for (const suffix of ["", "-wal", "-shm"]) {
    if (fs.existsSync(legacy + suffix)) {
      fs.renameSync(legacy + suffix, current + suffix);
    }
  }
  logger.info(`Migrated legacy database ${legacy} -> ${current}`);
}

/**
 * Opens the app database. DB_DIR defaults to "data"; the special value
 * ":memory:" gives an in-memory database (used by tests).
 */
export function openDbs(): void {
  if (appDb?.open) return;

  const dbDir = process.env.DB_DIR || "data";

  if (dbDir === ":memory:") {
    appDb = new Database(":memory:");
  } else {
    fs.mkdirSync(dbDir, { recursive: true });
    migrateLegacyDb(dbDir);
    appDb = new Database(path.join(dbDir, DB_NAME));
    appDb.pragma("journal_mode = WAL");
  }

  appDb.pragma("busy_timeout = 5000");
  appDb.pragma("foreign_keys = ON");
  appDb.exec(SCHEMA);

  logger.info(
    dbDir === ":memory:"
      ? "Database initialized (in-memory)"
      : `Database initialized at: ${path.resolve(dbDir, DB_NAME)}`,
  );
}

export function closeDbs(): void {
  if (appDb?.open) appDb.close();
}

export function pingAppDb(): boolean {
  try {
    appDb.prepare("SELECT 1").get();
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Sets
// ---------------------------------------------------------------------------

export type SetWithCount = ExerciseSetRow & { exercise_count: number };

export function dbListSetsWithCounts(): SetWithCount[] {
  return appDb
    .prepare(
      `SELECT s.*, COUNT(e.id) as exercise_count
       FROM exercise_sets s
       LEFT JOIN exercises e ON s.id = e.set_id
       GROUP BY s.id
       ORDER BY s.created_at DESC`,
    )
    .all() as SetWithCount[];
}

export function dbGetSetBySlug(slug: string): ExerciseSetRow | undefined {
  return appDb
    .prepare("SELECT * FROM exercise_sets WHERE slug = ?")
    .get(slug) as ExerciseSetRow | undefined;
}

export function dbGetSetById(id: number): ExerciseSetRow | undefined {
  return appDb.prepare("SELECT * FROM exercise_sets WHERE id = ?").get(id) as
    ExerciseSetRow | undefined;
}

export function dbGetExercisesForSet(setId: number): ExerciseRow[] {
  return appDb
    .prepare("SELECT * FROM exercises WHERE set_id = ? ORDER BY position ASC")
    .all(setId) as ExerciseRow[];
}

export function dbGetSetWithExercises(
  id: number,
): ExerciseSetWithExercises | undefined {
  const set = dbGetSetById(id);
  if (!set) return undefined;
  return { ...set, exercises: dbGetExercisesForSet(id) };
}

export function dbSlugExists(slug: string): boolean {
  return (
    appDb.prepare("SELECT id FROM exercise_sets WHERE slug = ?").get(slug) !==
    undefined
  );
}

function insertExercises(
  setId: number | bigint,
  exercises: ExerciseInput[],
  timestamp: string,
): void {
  const stmt = appDb.prepare(
    `INSERT INTO exercises (set_id, name, image_slug, duration, description, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const ex of exercises) {
    stmt.run(
      setId,
      ex.name,
      ex.imageSlug || null,
      ex.duration,
      ex.description,
      ex.position,
      timestamp,
      timestamp,
    );
  }
}

/** Creates a set and its exercises in one transaction. Returns the new set id. */
export function dbCreateSet(input: SetInput): number {
  return appDb.transaction((): number => {
    const timestamp = new Date().toISOString();
    const result = appDb
      .prepare(
        `INSERT INTO exercise_sets (name, slug, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.name, input.slug, "", timestamp, timestamp);
    insertExercises(result.lastInsertRowid, input.exercises, timestamp);
    return Number(result.lastInsertRowid);
  })();
}

/**
 * Updates a set, replacing all of its exercises, in one transaction.
 * Returns the image slugs of the replaced exercises (for orphan cleanup),
 * or undefined if the set doesn't exist.
 */
export function dbUpdateSet(
  id: number,
  input: SetInput,
): { previousImageSlugs: string[] } | undefined {
  return appDb.transaction(() => {
    if (!dbGetSetById(id)) return undefined;

    const timestamp = new Date().toISOString();
    appDb
      .prepare(
        `UPDATE exercise_sets SET name = ?, slug = ?, description = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(input.name, input.slug, "", timestamp, id);

    const previous = appDb
      .prepare("SELECT image_slug FROM exercises WHERE set_id = ?")
      .all(id) as Pick<ExerciseRow, "image_slug">[];
    appDb.prepare("DELETE FROM exercises WHERE set_id = ?").run(id);
    insertExercises(id, input.exercises, timestamp);

    return {
      previousImageSlugs: previous
        .map((r) => r.image_slug)
        .filter((s): s is string => Boolean(s)),
    };
  })();
}

/**
 * Deletes a set (exercises cascade). Returns the image slugs of its exercises
 * for cleanup, or undefined if the set doesn't exist.
 */
export function dbDeleteSet(id: number): { imageSlugs: string[] } | undefined {
  return appDb.transaction(() => {
    const rows = appDb
      .prepare("SELECT image_slug FROM exercises WHERE set_id = ?")
      .all(id) as Pick<ExerciseRow, "image_slug">[];
    const result = appDb
      .prepare("DELETE FROM exercise_sets WHERE id = ?")
      .run(id);
    if (result.changes === 0) return undefined;
    return {
      imageSlugs: rows
        .map((r) => r.image_slug)
        .filter((s): s is string => Boolean(s)),
    };
  })();
}

// ---------------------------------------------------------------------------
// Completions
// ---------------------------------------------------------------------------

export function dbGetCompletionsForUser(username: string): CompletionData[] {
  return appDb
    .prepare(
      `SELECT set_slug, COUNT(*) as completions, MAX(completed_at) as last_completed_at
       FROM completions
       WHERE username = ?
       GROUP BY set_slug`,
    )
    .all(username) as CompletionData[];
}

export function dbRecordCompletion(
  setSlug: string,
  username: string | null,
): void {
  appDb
    .prepare(
      "INSERT INTO completions (set_slug, username, completed_at) VALUES (?, ?, ?)",
    )
    .run(setSlug, username, new Date().toISOString());
}
