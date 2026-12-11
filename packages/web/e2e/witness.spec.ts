/** Witness page (`/`): the three steps, the console drawing on the plan, the sheets. */
import { expect, test } from "@playwright/test";

test("Witness page walks the three steps and draws query answers on the plan", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await expect(page.getByTestId("app-main")).toHaveAttribute("data-status", "ready", {
    timeout: 10_000,
  });
  await expect(page.getByTestId("headline")).toBeVisible();
  await expect(page.getByTestId("query-ms")).toContainText("ms");
  await expect(page.getByText("Full explorer")).toHaveCount(0);
  await page.getByTestId("run-query").click();
  await expect(page.getByText(/measured in this tab, run 2/)).toBeVisible();
  await expect(page.getByText("Rows pinned on the plan, in time order")).toBeVisible();

  // Step 2: the risk profile runs in the tab, then the simulated contact lands.
  await page.getByTestId("next-step").click();
  await expect(page.getByTestId("headline")).toContainText("Simulated", { timeout: 15_000 });
  await expect(page.getByTestId("headline")).toContainText(/entities contaminated over \d+ hops/);
  const handle = page.getByTestId("whatif-handle");
  await expect(handle).toBeVisible();
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("headline")).toContainText("22:10");

  // Step 3: Q3 runs by itself and its answers are pinned one by one.
  await page.getByTestId("next-step").click();
  await expect(page.getByTestId("answer-count")).not.toHaveText("0", { timeout: 8_000 });

  // Scrub: clicking the axis moves the playhead.
  const track = page.getByTestId("timeline-track");
  const box = await track.boundingBox();
  if (box) await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2);
  await expect(track).toHaveAttribute("aria-valuetext", /^0[3-6]:/);

  await page.getByTestId("sheet-benchmark").click();
  await expect(page.getByRole("region", { name: "Benchmark" })).toContainText("questions");
  await expect(page.getByTestId("bench-heroes")).toContainText("correct answers");
  await expect(page.getByTestId("question-grid")).toContainText("Question");
  await page.getByTestId("sheet-pipeline").click();
  await expect(page.getByRole("region", { name: "Pipeline" })).toContainText("scene.rl");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("Witness switches surgery and runs the what-if on a case without breaches", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("app-main")).toHaveAttribute("data-status", "ready", {
    timeout: 10_000,
  });
  const other = page.getByTestId("case-007");
  if ((await other.count()) === 0) test.skip(true, "cartridge 007 is not in this build");
  await other.click();
  await expect(page.getByTestId("case-007")).toHaveAttribute("aria-pressed", "true", {
    timeout: 15_000,
  });
  await expect(page.getByTestId("headline")).toContainText("0breaches");
  await page.getByTestId("next-step").click();
  await expect(page.getByTestId("headline")).toContainText("Simulated", { timeout: 20_000 });
});
