// Pure validation helpers (no I/O), unit-tested directly.

/**
 * Validates that an imageSlug is safe (no path traversal)
 */
export function isValidImageSlug(slug: string): boolean {
  if (!slug) return false;
  // Check for path separators and parent directory references
  if (slug.includes("/") || slug.includes("\\") || slug.includes("..")) {
    return false;
  }
  // Only allow alphanumeric, hyphens, and underscores
  return /^[a-z0-9-_]+$/i.test(slug);
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Validates a slug format (lowercase alphanumeric with hyphens)
 */
export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9-]+$/.test(slug);
}

/**
 * Validates import data structure
 */
export function validateImportData(data: unknown): {
  valid: boolean;
  error?: string;
} {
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
      !Number.isFinite(ex.duration) ||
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
