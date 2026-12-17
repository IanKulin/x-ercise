import { expect, type Page } from "@playwright/test";

let counter = 0;

/** A slug unique within this run, so specs never depend on each other's data. */
export function uniqueSlug(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export interface SetSpec {
  name: string;
  slug: string;
  exercises: { name: string; duration: number; description: string }[];
}

/** Creates a set through the admin form. Ends on the dashboard. */
export async function createSet(page: Page, spec: SetSpec): Promise<void> {
  await page.goto("/admin/sets/new");
  const form = page.locator("#setForm");
  await form.locator("#name").fill(spec.name);
  await form.locator("#slug").fill(spec.slug);

  for (const [i, ex] of spec.exercises.entries()) {
    await page.locator("#addExerciseBtn").click();
    const item = page.locator(".exercise-item").nth(i);
    await item.locator('input[name$="[name]"]').fill(ex.name);
    await item.locator('input[name$="[duration]"]').fill(String(ex.duration));
    await item.locator("textarea").fill(ex.description);
  }

  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/admin\?saved=created/);
}

/** Stores the username the way public pages do, before any script runs. */
export async function setUsername(page: Page, username: string): Promise<void> {
  await page.addInitScript((name) => {
    localStorage.setItem("x-ercise-username", name);
  }, username);
}
