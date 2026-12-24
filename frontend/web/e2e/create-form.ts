import type { Locator, Page } from "@playwright/test";

/*
 * Filling in the parts of the activity form that are not one plain field: the day, a new place and
 * the folded parts. Create and Manage share the form, and the real-stack journeys use it too.
 */

export async function pickDay(page: Page, day: string) {
  await page.getByRole("radio", { name: "Pick date" }).check();
  await page.getByLabel("Date", { exact: true }).fill(day);
}

/** The one search box for the place. */
export const placeBox = (page: Page): Locator =>
  page.getByRole("combobox", { name: "Place", exact: true });

/** Types a place that is not in the list, then its area (when it has none yet) and its address. */
export async function newPlace(
  page: Page,
  { name, areaId, address }: { name: string; areaId?: string; address: string },
) {
  await placeBox(page).fill(name);
  // Enter closes the list of suggestions.
  await placeBox(page).press("Enter");
  if (areaId) await page.getByLabel("Area", { exact: true }).selectOption(areaId);
  await page.getByLabel("Address", { exact: true }).fill(address);
}

/** Opens a folded part and returns it. */
export async function openPart(page: Page, title: "Add what to bring" | "Advanced settings") {
  const part = page.locator("details").filter({ has: page.getByText(title) });
  await part.locator("summary").click();
  return part;
}
