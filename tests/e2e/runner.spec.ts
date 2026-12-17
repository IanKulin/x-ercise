import { test, expect } from "@playwright/test";
import { createSet, setUsername, uniqueSlug } from "./helpers.ts";

async function makeRunnerSet(page: import("@playwright/test").Page) {
  const slug = uniqueSlug("run");
  await createSet(page, {
    name: `Run ${slug}`,
    slug,
    exercises: [
      { name: "First move", duration: 1, description: "Do the first thing" },
      { name: "Second move", duration: 1, description: "Do the second thing" },
    ],
  });
  return slug;
}

test("runner: timer flow through to a recorded completion", async ({
  page,
}) => {
  const slug = await makeRunnerSet(page);
  const username = uniqueSlug("runner");
  await setUsername(page, username);

  await page.goto(`/set/${slug}`);
  await expect(page.locator("#exercise-list")).toContainText("First move");

  await page.locator("#start-btn").click();
  await expect(page.locator("#current-exercise-name")).toHaveText("First move");
  await expect(page.locator("#current-exercise-description")).toHaveText(
    "Do the first thing",
  );

  // Pause toggles the button label
  await page.locator("#pause-btn").click();
  await expect(page.locator("#pause-btn")).toHaveText("Resume");
  await page.locator("#pause-btn").click();
  await expect(page.locator("#pause-btn")).toHaveText("Pause");

  await expect(page.locator("#current-exercise-name")).toHaveText(
    "Second move",
    { timeout: 10_000 },
  );

  await expect(page.locator("#confirmation-view")).toBeVisible({
    timeout: 10_000,
  });
  await page.locator("#confirm-yes-btn").click();
  await expect(page.locator("#completion-view")).toBeVisible();

  // The completion shows up on the home page for this user
  await expect
    .poll(async () => {
      await page.goto(`/?username=${username}`);
      return page.locator("li", { hasText: slug }).textContent();
    })
    .toContain("Completed 1 times");
});

test("runner: cancelling records nothing", async ({ page }) => {
  const slug = await makeRunnerSet(page);
  const username = uniqueSlug("canceller");
  await setUsername(page, username);

  await page.goto(`/set/${slug}`);
  await page.locator("#start-btn").click();
  await page.locator("#cancel-btn").click();
  await expect(page.locator("#cancellation-view")).toBeVisible();

  await page.goto(`/?username=${username}`);
  await expect(page.locator("li", { hasText: slug })).not.toContainText(
    "Completed",
  );
});

test("runner: declining the confirmation records nothing", async ({ page }) => {
  const slug = await makeRunnerSet(page);
  const username = uniqueSlug("decliner");
  await setUsername(page, username);

  await page.goto(`/set/${slug}`);
  await page.locator("#start-btn").click();
  await expect(page.locator("#confirmation-view")).toBeVisible({
    timeout: 15_000,
  });
  await page.locator("#confirm-no-btn").click();
  await expect(page.locator("#cancellation-view")).toBeVisible();

  await page.goto(`/?username=${username}`);
  await expect(page.locator("li", { hasText: slug })).not.toContainText(
    "Completed",
  );
});
