/** Witness page (`/`): boots on the default cartridge, runs live queries, switches sheets. */
import { expect, test } from "@playwright/test";

test("Witness page boots, re-runs a query and plays the what-if", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await expect(page.getByTestId("app-main")).toHaveAttribute("data-status", "ready", {
    timeout: 10_000,
  });
  await expect(page.getByTestId("headline")).toBeVisible();
  await expect(page.getByTestId("query-ms")).toContainText("ms");
  await page.getByTestId("run-query").click();
  await expect(page.getByText(/measured in this tab, run 2/)).toBeVisible();

  const shift = page.getByTestId("scenario-shift");
  if ((await shift.count()) > 0) {
    await shift.click();
    await expect(page.getByTestId("headline")).toContainText("Simulated");
    await expect(page.getByTestId("headline")).toContainText(/entities contaminated over \d+ hops/);
  }

  await page.getByTestId("sheet-benchmark").click();
  await expect(page.getByRole("region", { name: "Benchmark" })).toContainText("questions");
  await page.getByTestId("sheet-pipeline").click();
  await expect(page.getByRole("region", { name: "Pipeline" })).toContainText("scene.rl");
  expect(errors, errors.join("\n")).toEqual([]);
});
