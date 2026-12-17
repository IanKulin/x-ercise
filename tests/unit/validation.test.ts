import { describe, it } from "node:test";
import assert from "node:assert";
import {
  isValidSlug,
  isValidImageSlug,
  slugify,
  validateImportData,
} from "../../src/validation.ts";

const validSet = () => ({
  name: "Set",
  slug: "set",
  exercises: [{ name: "Squat", duration: 30, description: "Squat down" }],
});

/** Returns the set with the first exercise's fields overridden. */
function withExercise(overrides: Record<string, unknown>) {
  const data = validSet();
  Object.assign(data.exercises[0]!, overrides);
  return data;
}

describe("isValidSlug", () => {
  it("accepts lowercase alphanumerics and hyphens", () => {
    assert.ok(isValidSlug("morning-warm-up"));
    assert.ok(isValidSlug("set2"));
  });

  it("rejects uppercase, spaces, underscores, slashes, and empty", () => {
    for (const bad of ["Upper", "a b", "a_b", "", "a/b"]) {
      assert.ok(!isValidSlug(bad), bad);
    }
  });
});

describe("isValidImageSlug", () => {
  it("accepts alphanumerics, hyphens, underscores, either case", () => {
    assert.ok(isValidImageSlug("jumping-jacks"));
    assert.ok(isValidImageSlug("Img_01"));
  });

  it("rejects empty values", () => {
    assert.ok(!isValidImageSlug(""));
  });

  it("rejects path traversal, separators, and extensions", () => {
    for (const bad of ["../etc", "a/b", "a\\b", "..", "a..b", "a.png"]) {
      assert.ok(!isValidImageSlug(bad), bad);
    }
  });
});

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    assert.strictEqual(slugify("Jumping Jacks!"), "jumping-jacks");
  });

  it("trims leading and trailing separators", () => {
    assert.strictEqual(slugify("  --Hello World--  "), "hello-world");
  });

  it("returns an empty string when nothing usable remains", () => {
    assert.strictEqual(slugify("!!!"), "");
  });
});

describe("validateImportData", () => {
  it("accepts a valid set", () => {
    assert.deepStrictEqual(validateImportData(validSet()), { valid: true });
  });

  it("accepts optional imageSlug and position", () => {
    assert.ok(
      validateImportData(withExercise({ imageSlug: "squat", position: 0 }))
        .valid,
    );
  });

  it("rejects non-objects", () => {
    for (const bad of [null, undefined, "x", 5]) {
      assert.strictEqual(validateImportData(bad).valid, false);
    }
  });

  it("rejects missing name or slug", () => {
    assert.match(
      validateImportData({ ...validSet(), name: "" }).error!,
      /"name"/,
    );
    assert.match(
      validateImportData({ ...validSet(), slug: undefined }).error!,
      /"slug"/,
    );
  });

  it("rejects an invalid slug format", () => {
    assert.match(
      validateImportData({ ...validSet(), slug: "Bad Slug" }).error!,
      /Slug must be/,
    );
  });

  it("rejects missing or empty exercises", () => {
    assert.strictEqual(
      validateImportData({ ...validSet(), exercises: [] }).valid,
      false,
    );
    assert.strictEqual(
      validateImportData({ ...validSet(), exercises: "nope" }).valid,
      false,
    );
  });

  it("rejects out-of-range or non-numeric durations", () => {
    for (const duration of [0, 3601, "30", NaN]) {
      assert.match(
        validateImportData(withExercise({ duration })).error!,
        /Exercise 0: duration/,
      );
    }
  });

  it("rejects an exercise with no description or name", () => {
    assert.match(
      validateImportData(withExercise({ description: "" })).error!,
      /"description"/,
    );
    assert.match(
      validateImportData(withExercise({ name: "" })).error!,
      /"name"/,
    );
  });

  it("rejects an unsafe imageSlug and a non-numeric position", () => {
    assert.match(
      validateImportData(withExercise({ imageSlug: "../x" })).error!,
      /imageSlug/,
    );
    assert.match(
      validateImportData(withExercise({ position: "1" })).error!,
      /position/,
    );
  });

  it("reports the index of the failing exercise", () => {
    const data = validSet();
    data.exercises.push({ name: "", duration: 10, description: "x" });
    assert.match(validateImportData(data).error!, /Exercise 1/);
  });
});
