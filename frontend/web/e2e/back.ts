import { expect, type Locator, type Page } from "@playwright/test";

/*
 * Back closes a window before it leaves the page (ui-spec 6.1). Every window has a test with these
 * steps, next to the other tests of its page.
 */
const BEFORE = "/before-the-app";

/** Opens a page of the app with another page before it, so leaving the app can be seen. */
export async function gotoFromOutside(page: Page, path: string) {
  await page.route(`**${BEFORE}`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Before</title>" }),
  );
  await page.goto(BEFORE);
  await page.goto(path);
}

async function expectLeft(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL(BEFORE);
}

type Window = { dialog: Locator; open: () => Promise<unknown> };

/**
 * From the page opened with `gotoFromOutside`: Back closes the window and stays on the page, Forward
 * leaves no entry that does nothing, a reload opens the window again only if it is in the address
 * (`param`), and in the end one Back leaves the page.
 */
export async function expectBackCloses(
  page: Page,
  { dialog, open, param }: Window & { param?: string },
) {
  const address = page.url();
  const closed = async () => {
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(address);
  };
  const opened = async () => {
    await expect(dialog).toBeVisible();
    const { searchParams } = new URL(page.url());
    if (param) expect([...searchParams].map((pair) => pair.join("="))).toContain(param);
    else expect(page.url()).toBe(address);
  };

  await open();
  await opened();
  await page.goBack();
  await closed();

  await page.goForward();
  if (param) {
    await opened();
    await page.goBack();
  }
  await closed();
  const entry = () => page.evaluate(() => JSON.stringify(history.state));
  await expect.poll(entry).not.toContain("overlays");

  await open();
  await opened();
  await page.reload();
  if (param) {
    await opened();
    await page.goBack();
  }
  await expect(page.locator("#main")).toBeVisible();
  await closed();
  await expectLeft(page);
}

/**
 * With unsaved input every way to close the window asks first. Back at the question keeps editing.
 * `cancel` is the button that closes it, if it has one besides the X.
 */
export async function expectQuestion(
  page: Page,
  {
    dialog,
    open,
    change,
    kept,
    cancel,
  }: Window & { change: () => Promise<unknown>; kept: () => Promise<unknown>; cancel?: Locator },
) {
  const address = page.url();
  const question = page.getByRole("alertdialog", { name: "Discard changes?" });
  await open();
  await change();
  const at = page.url();
  const stays = async () => {
    await expect(question).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await kept();
    expect(page.url()).toBe(at);
  };

  await page.goBack();
  await question.getByRole("button", { name: "Keep editing" }).click();
  await stays();
  for (const press of [
    () => page.keyboard.press("Escape"),
    () => dialog.getByRole("button", { name: "Close", exact: true }).last().click(),
    ...(cancel ? [() => cancel.click()] : []),
  ]) {
    await press();
    await expect(question).toBeVisible();
    await page.keyboard.press("Escape");
    await stays();
  }
  await page.goBack();
  await expect(question).toBeVisible();
  await page.goBack();
  await stays();

  await page.goBack();
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(question).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(address);
  await expectLeft(page);
}
