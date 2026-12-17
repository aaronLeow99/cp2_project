import type { Page } from "@playwright/test";

/** Wait for finite animations to settle, including when a transition is replaced or cancelled. */
export async function waitForFiniteAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => {
      const endTime = animation.effect?.getComputedTiming().endTime;
      return endTime === Infinity || (!animation.pending && animation.playState !== "running");
    }),
  );
}
