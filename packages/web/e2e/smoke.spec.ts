/**
 * T2.7 smoke: boot < 10 s, 0 console errors, breach chain rendered, Replay,
 * What-If (vs fixtures/toy-or/expected.json), Query Lab, Diff, local .mp4 seek.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";

const repoRoot = resolve(import.meta.dirname, "../../..");
const expected = JSON.parse(readFileSync(join(repoRoot, "fixtures/toy-or/expected.json"), "utf8")) as {
  q1_all_contaminated: { entity: string; witness_chain: string[] }[];
  q4_whatif_cut_ev06: { entities_saved: string[]; protocol_breaches_prevented: number };
};

const errors: string[] = [];
function watchConsole(page: Page): void {
  page.on("console", (m: ConsoleMessage) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
}

async function boot(page: Page, query = ""): Promise<number> {
  watchConsole(page);
  const t0 = Date.now();
  await page.goto(`/${query}`);
  await expect(page.getByTestId("app-main")).toHaveAttribute("data-status", "ready", { timeout: 10_000 });
  return Date.now() - t0;
}

test.afterEach(() => {
  expect(errors, errors.join("\n")).toEqual([]);
  errors.length = 0;
});

test("boots in < 10 s with live metrics and the breach chain drawn", async ({ page }) => {
  const ms = await boot(page);
  expect(ms).toBeLessThan(10_000);
  await expect(page.getByTestId("metrics-bar")).toBeVisible();
  await expect(page.getByTestId("metric-hydrate")).toContainText("ms");
  await expect(page.getByTestId("headline")).toContainText(/touched the sterile/);
  await expect(page.getByTestId("footer")).toContainText("not a medical device");
  await expect(page.getByTestId("footer")).toContainText("MM-OR");
  const breach = page.locator('[data-testid="contact-edge"][data-state="breach"]');
  await expect(breach.first()).toBeVisible();
  const hops = await page.locator('[data-testid="contact-edge"][data-state="propagation"]').count();
  expect(hops).toBeGreaterThan(0);
  await breach.first().getByTestId("edge-hit").click(); // the 14 px transparent hit area
  await expect(page.getByTestId("provenance-panel")).toContainText("Breach origin");
});

test("Chain Replay steps through the chain and drives the swimlane", async ({ page }) => {
  await boot(page);
  await page.getByTestId("tab-replay").click();
  const longest = Math.max(...expected.q1_all_contaminated.map((c) => c.witness_chain.length));
  await expect(page.getByTestId("replay-card")).toHaveCount(longest);
  await page.getByTestId("replay-card").nth(1).click(); // clicking a card also stops autoplay
  await expect(page.getByTestId("replay-progress")).toHaveText(`2/${longest}`);
  await expect(page.getByTestId("replay-card").nth(1)).toHaveAttribute("data-state", "current");
  const cardTime = (await page.getByTestId("replay-card").nth(1).locator("span.font-mono").first().textContent()) ?? "";
  await expect(page.getByTestId("provenance-panel")).toContainText(cardTime.trim());
  await page.getByTestId("replay-next").click();
  await expect(page.getByTestId("replay-progress")).toHaveText(`3/${longest}`);
});

test("What-If: cutting the breach saves the expected entities without mutating the graph", async ({ page }) => {
  await boot(page);
  await page.getByTestId("tab-whatif").click();
  const breachLink = page.locator('[data-testid="whatif-link"][data-event="ev06"]');
  await breachLink.getByTestId("whatif-cut").click();
  await expect(page.getByTestId("whatif-saved")).toHaveAttribute("data-value", String(expected.q4_whatif_cut_ev06.entities_saved.length));
  await expect(page.getByTestId("whatif-prevented")).toHaveAttribute(
    "data-value",
    String(expected.q4_whatif_cut_ev06.protocol_breaches_prevented),
  );
  await expect(page.locator('[data-testid="contact-edge"][data-event="ev06"]').first()).toHaveAttribute("data-state", "cut");
  await expect(page.getByTestId("scenario-banner")).toBeVisible();
  await page.getByTestId("whatif-clear").click();
  await expect(page.getByTestId("whatif-saved")).toHaveAttribute("data-value", "0");
  await expect(page.locator('[data-testid="contact-edge"][data-event="ev06"]').first()).toHaveAttribute("data-state", "breach");
});

test("Query Lab runs Q0–Q3 + hybrid presets in WASM with a latency badge", async ({ page }) => {
  await boot(page);
  await page.getByTestId("tab-lab").click();
  for (const id of ["run-q0", "run-q1", "run-q3"]) {
    await page.getByTestId(id).click();
    await expect(page.getByTestId("latency-badge")).toContainText("WASM");
    await expect(page.getByTestId("lab-result")).not.toContainText("Relate:");
  }
  const presets = page.locator('[data-testid^="run-q2-"]');
  const n = await presets.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await presets.nth(i).click();
    await expect(page.getByTestId("latency-badge")).toContainText("WASM");
  }
  await page.getByTestId("toggle-cypher").click();
  await expect(page.getByTestId("cypher-viewer")).toContainText("CYPHER 25");
  await expect(page.getByTestId("cypher-viewer")).not.toContainText("CYPHER 5");
});

test("Diff tab compares cartridges and the selector switches cartridge", async ({ page }) => {
  await boot(page);
  await page.getByTestId("tab-diff").click();
  await expect(page.getByTestId("diff-table").locator("thead th")).toHaveCount(4);
  await expect(page.getByTestId("diff-table")).toContainText("Breach origins (Q0)");
  await page.getByTestId("cartridge-select").selectOption("toy-chain");
  await expect(page.getByTestId("cartridge-badge")).toContainText("toy-chain");
  await expect(page.getByTestId("app-main")).toHaveAttribute("data-status", "ready");
  await expect(page).toHaveURL(/cartridge=toy-chain/);
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test("local .mp4 drop auto-seeks to t − 2 s (generated test clip, never committed)", async ({ page }) => {
  test.skip(!hasFfmpeg, "ffmpeg not installed");
  const dir = mkdtempSync(join(tmpdir(), "v2r-e2e-"));
  const mp4 = join(dir, "toy-or-test.mp4");
  // 80 s synthetic clip = toy-or duration. VP9-in-MP4 so open-source Chromium can decode it.
  execFileSync("ffmpeg", [
    "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x120:rate=5:duration=80",
    "-c:v", "libvpx-vp9", "-b:v", "50k", "-deadline", "realtime", "-cpu-used", "8", mp4,
  ]);
  await boot(page);
  await page.getByTestId("tab-replay").click();
  await page.getByTestId("video-input").setInputFiles(mp4);
  const video = page.getByTestId("replay-video");
  await expect(video).toBeVisible();
  await expect(page.getByTestId("video-checks")).toContainText("Duration matches");
  await page.getByTestId("replay-card").nth(1).click(); // ev08 @ 00:30 → clip [28 s, 32 s]
  await expect.poll(async () => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 8000 }).toBeGreaterThanOrEqual(27.9);
  const t = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(t).toBeLessThanOrEqual(32.5);
});
