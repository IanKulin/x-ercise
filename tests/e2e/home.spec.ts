import { test, expect } from "@playwright/test";
import { createSet, uniqueSlug } from "./helpers.ts";

test("home page lists sets and shows completion stats for a username", async ({
  page,
}) => {
  const slug = uniqueSlug("home");
  const username = uniqueSlug("user");
  await createSet(page, {
    name: `Home ${slug}`,
    slug,
    exercises: [{ name: "Squat", duration: 1, description: "Squat down" }],
  });

  // Without a username: set is listed, no completion stats
  await page.goto("/");
  const item = page.locator("li", { hasText: `Home ${slug}` });
  await expect(item).toBeVisible();
  await expect(item).not.toContainText("Completed");

  // Record a completion directly, then view with the username
  const res = await page.request.post("/completions", {
    form: { set_slug: slug, username },
  });
  expect(res.status()).toBe(201);

  await page.goto(`/?username=${username}`);
  await expect(page.locator("li", { hasText: `Home ${slug}` })).toContainText(
    "Completed 1 times",
  );

  // Another user has no history for this set
  await page.goto("/?username=someone-else");
  await expect(
    page.locator("li", { hasText: `Home ${slug}` }),
  ).not.toContainText("Completed");
});

test("home page prompts for a name and redirects with it", async ({ page }) => {
  page.once("dialog", (dialog) => dialog.accept("Pat"));
  await page.goto("/");
  await expect(page).toHaveURL(/username=Pat/);
  await expect(page.locator("header")).toContainText("Welcome, Pat!");
});

test("unknown set returns the error page", async ({ page }) => {
  const res = await page.goto("/set/does-not-exist");
  expect(res?.status()).toBe(404);
});

test("health endpoint reports ok", async ({ request }) => {
  const res = await request.get("/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ app_okay: true, database_okay: true });
});
