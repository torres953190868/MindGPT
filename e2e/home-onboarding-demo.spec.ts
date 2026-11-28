import { expect, test } from "@playwright/test";

// playwright.config.ts skips automatic playback for unrelated tests.
// These tests exercise the real default homepage and /demo experiences.
test.use({ storageState: { cookies: [], origins: [] } });

// Pre-compile /demo before parallel `/` tests start so Next.js dev mode does not
// trigger a mid-test Fast Refresh on shared workspace chunks while checking focus.
test.beforeAll(async ({ request }) => {
  await request.get("/demo");
});

test("home composer never flashes while the first-visit demo starts", async ({ page }) => {
  await page.addInitScript(() => {
    const samples = { frames: 0, visibleFrames: 0 };
    Object.assign(window, { __homeComposerStartupSamples: samples });

    function sampleFrame() {
      const composer = document.querySelector<HTMLElement>(
        "[data-home-composer='true']",
      );
      if (composer) {
        samples.frames += 1;
        const style = getComputedStyle(composer);
        if (style.visibility === "visible" && Number(style.opacity) > 0) {
          samples.visibleFrames += 1;
        }
      }
      window.requestAnimationFrame(sampleFrame);
    }

    window.requestAnimationFrame(sampleFrame);
  });

  // Let the server HTML and CSS paint before hydration, as on a cold/slow first visit.
  let releaseScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  await page.route("**/_next/static/chunks/**", async (route) => {
    if (route.request().resourceType() === "script") await scriptsReady;
    await route.continue();
  });

  try {
    await page.goto("/", { waitUntil: "commit" });
    await expect(page.getByTestId("home-hero")).toBeVisible();
  } finally {
    releaseScripts();
  }

  await expect(page.getByTestId("home-demo-card")).toBeVisible();
  await expect(page.getByTestId("home-demo-ghost").first()).toBeVisible();
  const samples = await page.evaluate(() =>
    (window as typeof window & {
      __homeComposerStartupSamples: { frames: number; visibleFrames: number };
    }).__homeComposerStartupSamples,
  );
  expect(samples.frames).toBeGreaterThan(0);
  expect(samples.visibleFrames).toBe(0);
});

test("home demo dismisses on click, persists across reload, and can be replayed on demand", async ({
  page,
}) => {
  await page.goto("/");

  const mindMap = page.getByTestId("mind-map");
  const demoCard = page.getByTestId("home-demo-card");
  const input = page.getByTestId("message-instruction-input");
  const replayButton = page.getByTestId("replay-home-demo-button");

  await expect(demoCard).toBeVisible();
  await expect(mindMap).toHaveAttribute("data-home-demo", "playing");
  await expect(page.getByTestId("home-demo-ghost").first()).toBeVisible();
  await expect(replayButton).toHaveCount(0);

  await demoCard.click();

  await expect(input).toBeFocused();
  await expect(demoCard).toHaveCount(0);
  await expect(page.getByTestId("home-demo-ghost")).toHaveCount(0);
  await expect(mindMap).not.toHaveAttribute("data-home-demo", /.*/);
  await expect(replayButton).toBeVisible();

  await input.pressSequentially("hello");
  await expect(input).toHaveValue("hello");

  // Dismissal persists across reloads so returning visitors land directly on the composer.
  await page.reload();
  await expect(input).toBeVisible();
  await expect(demoCard).toHaveCount(0);
  await expect(mindMap).not.toHaveAttribute("data-home-demo", /.*/);
  await expect(replayButton).toBeVisible();

  // Users can replay the demo on demand and dismiss it again.
  await replayButton.click();
  await expect(mindMap).toHaveAttribute("data-home-demo", "playing");
  await expect(demoCard).toBeVisible();
  await expect(replayButton).toHaveCount(0);

  await demoCard.click();
  await expect(input).toBeFocused();
  await expect(demoCard).toHaveCount(0);
  await expect(mindMap).not.toHaveAttribute("data-home-demo", /.*/);
  await expect(replayButton).toBeVisible();
});

test("focusing the home composer stops the demo and persists dismissal", async ({ page }) => {
  await page.goto("/");

  const demoCard = page.getByTestId("home-demo-card");
  const input = page.getByTestId("message-instruction-input");

  await expect(demoCard).toBeVisible();
  await input.focus();

  await expect(input).toBeFocused();
  await expect(demoCard).toHaveCount(0);
  await expect(page.getByTestId("mind-map")).not.toHaveAttribute(
    "data-home-demo",
    /.*/,
  );

  await page.reload();
  await expect(input).toBeVisible();
  await expect(demoCard).toHaveCount(0);
});

test("idle wait after dismissal does not hijack focus or auto-replay the demo", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");

  const demoCard = page.getByTestId("home-demo-card");
  const input = page.getByTestId("message-instruction-input");

  await expect(demoCard).toBeVisible();
  await demoCard.click();
  await page.clock.runFor(2_000);
  await expect(demoCard).toHaveCount(0);
  await expect(input).toBeFocused();

  await page.clock.runFor(15_000);
  await expect(demoCard).toHaveCount(0);
  await expect(page.getByTestId("mind-map")).not.toHaveAttribute(
    "data-home-demo",
    /.*/,
  );
  await expect(input).toBeFocused();
});

test("home demo is skipped and replay button is hidden when the user prefers reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto("/");

  // Nodes become visible only after React Flow measured them on the client,
  // which is after the demo would have started.
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect(page.getByTestId("message-instruction-input")).toBeVisible();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await page.clock.runFor(12_000);
  await expect(page.getByTestId("mind-map")).not.toHaveAttribute(
    "data-home-demo",
    /.*/,
  );
  await expect(page.getByTestId("home-demo-card")).toHaveCount(0);
  await expect(page.getByTestId("replay-home-demo-button")).toHaveCount(0);
  await expect(page.getByTestId("home-explore-demo-link")).toBeVisible();
});

test("interactive read-only sample canvas is reachable from home and supports local exploration", async ({
  page,
}) => {
  await page.goto("/");

  const exploreLink = page.getByTestId("home-explore-demo-link");
  await expect(exploreLink).toBeVisible();
  await exploreLink.click();

  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByTestId("demo-workspace-banner")).toBeVisible();
  await expect(page.getByTestId("branch-node-card")).toHaveCount(7);

  // Multi-turn badge displays on the √d_k branch node
  const sqrtCard = page.locator(
    "[data-testid='branch-node-card'][data-node-id='sample-node-sqrt-dk']",
  );
  await expect(sqrtCard.getByTestId("branch-node-turn-count")).toBeVisible();

  // Select the √d_k branch node via outline (works on both desktop and mobile drawers)
  const expandSidebarButton = page.getByTestId("expand-workspace-sidebar-button");
  if (await expandSidebarButton.isVisible()) {
    await expandSidebarButton.click();
  }
  await page
    .locator(
      "[data-testid='conversation-outline-item'][data-node-id='sample-node-sqrt-dk']",
    )
    .click();
  await expect(page.getByTestId("node-detail-panel")).toBeVisible();
  await expect(page.getByTestId("node-detail-panel")).toContainText("LayerNorm");

  async function closeMobileDrawerIfOpen() {
    const mobileBackdrop = page.getByTestId("mobile-drawer-backdrop");
    if (await mobileBackdrop.isVisible()) {
      await page.getByTestId("collapse-node-detail-panel-button").click();
      await expect(mobileBackdrop).toHaveCount(0);
    }
  }

  // Close mobile chat drawer before interacting with canvas cards on mobile viewports
  await closeMobileDrawerIfOpen();

  // Folding the root node hides its descendants locally and expanding restores them
  const rootCard = page.locator(
    "[data-testid='branch-node-card'][data-node-id='sample-node-root']",
  );
  await rootCard.getByTestId("toggle-children-button").click();
  await expect(page.getByTestId("branch-node-card")).toHaveCount(1);
  await closeMobileDrawerIfOpen();
  await rootCard.getByTestId("toggle-children-button").click();
  await expect(page.getByTestId("branch-node-card")).toHaveCount(7);
  await closeMobileDrawerIfOpen();

  // Attempting a mutation shows read-only notice without mutating the tree
  await rootCard.getByTestId("branch-right-button").click();
  await expect(page.getByTestId("demo-readonly-notice")).toBeVisible();
  await expect(page.getByTestId("branch-node-card")).toHaveCount(7);
});
