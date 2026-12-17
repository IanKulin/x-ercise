import { describe, it } from "node:test";
import assert from "node:assert";
import { withCompletions } from "../../src/completions.ts";

const sets = [
  { name: "A", slug: "a" },
  { name: "B", slug: "b" },
];

describe("withCompletions", () => {
  it("returns zero / null for every set when there are no completions", () => {
    const result = withCompletions(sets, []);
    assert.deepStrictEqual(
      result.map((s) => [s.slug, s.completions, s.last_completed_at]),
      [
        ["a", 0, null],
        ["b", 0, null],
      ],
    );
  });

  it("merges stats only into matching sets, preserving order", () => {
    const result = withCompletions(sets, [
      {
        set_slug: "b",
        completions: 3,
        last_completed_at: "2025-03-04T10:00:00.000Z",
      },
    ]);
    assert.deepStrictEqual(
      result.map((s) => s.slug),
      ["a", "b"],
    );
    assert.strictEqual(result[0]!.completions, 0);
    assert.strictEqual(result[1]!.completions, 3);
    assert.strictEqual(
      result[1]!.last_completed_at,
      new Date("2025-03-04T10:00:00.000Z").toLocaleDateString("en-AU"),
    );
  });

  it("ignores completions for sets that no longer exist", () => {
    const result = withCompletions(sets, [
      {
        set_slug: "gone",
        completions: 9,
        last_completed_at: "2025-01-01T00:00:00.000Z",
      },
    ]);
    assert.strictEqual(result.length, 2);
    assert.ok(result.every((s) => s.completions === 0));
  });
});
