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

/** Answers the search for a place. Saving a new one goes on to the handler registered before. */
export const savedPlaces = (page: Page, venues: object[]) =>
  page.route(/\/api\/v1\/venues(\?.*)?$/, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: venues }) : route.fallback(),
  );

const tag = (code: string, en: string, zh: string, ms: string, ...categories: string[]) => ({
  code,
  categories,
  labels: { en, "zh-CN": zh, ms },
});
/** Part of the tag catalogue, with the longest names: sports, music, and any activity. */
export const TAGS = [
  tag("badminton", "Badminton", "羽毛球", "Badminton", "sports"),
  tag("basketball", "Basketball", "篮球", "Bola keranjang", "sports"),
  tag("futsal", "Futsal", "室内足球", "Futsal", "sports"),
  tag("table-tennis", "Table tennis", "乒乓球", "Ping pong", "sports"),
  tag("tennis", "Tennis", "网球", "Tenis", "sports"),
  tag("volleyball", "Volleyball", "排球", "Bola tampar", "sports"),
  tag("karaoke", "Karaoke", "卡拉 OK", "Karaoke", "music-performance"),
  tag(
    "beginner-friendly",
    "Beginner friendly",
    "新手友好",
    "Mesra pemula",
    "sports",
    "music-performance",
  ),
  tag("indoors", "Indoors", "室内", "Dalam bangunan", "sports", "music-performance"),
];
export const tagCatalogue = (page: Page) =>
  page.route("**/api/v1/activity-tags", (route) => route.fulfill({ json: TAGS }));

/** Opens a folded part and returns it. */
export async function openPart(
  page: Page,
  title: "Add tags" | "Add what to bring" | "Advanced settings",
) {
  const part = page.locator("details").filter({ has: page.getByText(title) });
  await part.locator("summary").click();
  return part;
}
