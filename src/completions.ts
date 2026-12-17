import type {
  CompletionData,
  ExerciseSet,
  SetWithCompletions,
} from "./types.ts";

/**
 * Enriches sets with per-user completion stats. Uses a Map for O(1) lookup, so
 * the home page needs only two queries (sets, then completions) regardless of
 * how many sets there are. Sets with no completion data get zero / null.
 */
export function withCompletions(
  sets: { name: string; slug: string }[],
  completions: CompletionData[],
): SetWithCompletions[] {
  const bySlug = new Map<string, CompletionData>(
    completions.map((row) => [row.set_slug, row]),
  );

  return sets.map((setRow): SetWithCompletions => {
    const set: ExerciseSet = {
      name: setRow.name,
      slug: setRow.slug,
      exercises: [], // The home page doesn't need the full exercises
    };
    const completion = bySlug.get(set.slug);
    return {
      ...set,
      completions: completion ? completion.completions : 0,
      last_completed_at: completion?.last_completed_at
        ? new Date(completion.last_completed_at).toLocaleDateString("en-AU")
        : null,
    };
  });
}
