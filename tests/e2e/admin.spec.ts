import { test, expect } from "@playwright/test";
import { createSet, uniqueSlug } from "./helpers.ts";

const exercise = { name: "Plank", duration: 30, description: "Hold a plank" };

function rowFor(page: import("@playwright/test").Page, slug: string) {
  return page.locator("tr", { hasText: slug });
}

test("admin: create a set", async ({ page }) => {
  const slug = uniqueSlug("create");
  await createSet(page, {
    name: `Create ${slug}`,
    slug,
    exercises: [exercise],
  });

  await expect(page.locator(".notice")).toHaveText("Set created.");
  await expect(rowFor(page, slug)).toContainText(`Create ${slug}`);
});

test("admin: duplicate slug re-renders the form with input preserved", async ({
  page,
}) => {
  const slug = uniqueSlug("dupe");
  await createSet(page, { name: `First ${slug}`, slug, exercises: [exercise] });
  await page.goto("/admin/sets/new");
  const form = page.locator("#setForm");
  await form.locator("#name").fill("Second");
  await form.locator("#slug").fill(slug);
  await page.locator("#addExerciseBtn").click();
  const item = page.locator(".exercise-item").first();
  await item.locator('input[name$="[name]"]').fill("Kept name");
  await item.locator('input[name$="[duration]"]').fill("20");
  await item.locator("textarea").fill("kept description");
  await form.locator('button[type="submit"]').click();

  await expect(page.locator(".form-error")).toContainText("already exists");
  await expect(form.locator("#name")).toHaveValue("Second");
  await expect(
    page.locator('.exercise-item input[name$="[name]"]').first(),
  ).toHaveValue("Kept name");
});

test("admin: edit a set", async ({ page }) => {
  const slug = uniqueSlug("edit");
  await createSet(page, {
    name: `Before ${slug}`,
    slug,
    exercises: [exercise],
  });

  await rowFor(page, slug).getByTitle("Edit").click();
  const form = page.locator("#setForm");
  await form.locator("#name").fill(`After ${slug}`);
  await page
    .locator('.exercise-item input[name$="[name]"]')
    .first()
    .fill("Renamed exercise");
  await form.locator('button[type="submit"]').click();

  await expect(page).toHaveURL(/\/admin\?saved=updated/);
  await expect(rowFor(page, slug)).toContainText(`After ${slug}`);

  await rowFor(page, slug).getByTitle("Edit").click();
  await expect(
    page.locator('.exercise-item input[name$="[name]"]').first(),
  ).toHaveValue("Renamed exercise");
});

test("admin: delete a set after confirming", async ({ page }) => {
  const slug = uniqueSlug("delete");
  await createSet(page, {
    name: `Delete ${slug}`,
    slug,
    exercises: [exercise],
  });

  // Cancelling keeps the set
  await rowFor(page, slug).getByTitle("Delete").click();
  await expect(page.locator("#deleteModal")).toBeVisible();
  await page.locator("#cancelDeleteBtn").click();
  await expect(rowFor(page, slug)).toBeVisible();

  // Confirming removes it
  await rowFor(page, slug).getByTitle("Delete").click();
  await page.locator("#confirmDeleteBtn").click();
  await expect(page).toHaveURL(/\/admin\?saved=deleted/);
  await expect(rowFor(page, slug)).toHaveCount(0);
});

test("admin: export then import round-trips a set", async ({ page }) => {
  const slug = uniqueSlug("roundtrip");
  await createSet(page, {
    name: `Round ${slug}`,
    slug,
    exercises: [exercise, { ...exercise, name: "Bridge" }],
  });

  const downloadPromise = page.waitForEvent("download");
  await rowFor(page, slug).getByTitle("Export").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`${slug}.json`);
  const path = await download.path();
  const fs = await import("node:fs");
  const exported = JSON.parse(fs.readFileSync(path, "utf-8"));
  expect(exported.slug).toBe(slug);
  expect(exported.exercises).toHaveLength(2);

  // Importing the same slug auto-renames it with a numeric suffix
  await page.goto("/admin");
  await page.locator("#import-file").setInputFiles({
    name: `${slug}.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(exported)),
  });
  await expect(page).toHaveURL(/imported=true/);
  await expect(page.locator(".notice")).toContainText(`${slug}-1`);
  await expect(rowFor(page, `${slug}-1`)).toContainText("2");
});

test("admin: importing an invalid file shows an error", async ({ page }) => {
  await page.goto("/admin");
  let message = "";
  page.once("dialog", (dialog) => {
    message = dialog.message();
    void dialog.accept();
  });
  await page.locator("#import-file").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ not json"),
  });
  // Client-side check rejects it, so the page stays on the dashboard
  await expect(page).toHaveURL(/\/admin$/);
  expect(message).toContain("Invalid JSON file");
});
