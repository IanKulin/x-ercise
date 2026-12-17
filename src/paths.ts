import os from "os";
import path from "path";

/**
 * Directory for uploaded exercise images: `${DB_DIR}/images/exercises`.
 * Read from the environment on each call so tests can change DB_DIR.
 * With the in-memory DB (`DB_DIR=:memory:`) there is no real directory, so
 * images go under the OS temp dir instead.
 */
export function getImagesDir(): string {
  const dbDir = process.env.DB_DIR || "data";
  const base =
    dbDir === ":memory:"
      ? path.join(os.tmpdir(), "x-ercise-test")
      : path.resolve(dbDir);
  return path.join(base, "images", "exercises");
}
