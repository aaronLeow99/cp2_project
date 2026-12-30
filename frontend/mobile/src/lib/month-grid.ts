// Calendar arithmetic for the date field, on plain calendar days ("2026-12-24"), so no time zone can
// move a day.

/** The month of a day: "2026-12". */
export const monthOf = (day: string): string => day.slice(0, 7);

export function addDays(day: string, by: number): string {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + by);
  return next.toISOString().slice(0, 10);
}

export function addMonths(month: string, by: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The month's weeks from Monday to Sunday; null where a week reaches into another month. */
export function monthWeeks(month: string): (string | null)[][] {
  const [year, index] = month.split("-").map(Number);
  const lead = (new Date(Date.UTC(year, index - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, cell) => {
    const day = cell - lead + 1;
    return day < 1 || day > days ? null : `${month}-${String(day).padStart(2, "0")}`;
  });
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** Minutes offered by the time field: every 5, and the current one when it is another. */
export function minuteChoices(time: string): string[] {
  const steps = Array.from({ length: 12 }, (_, index) => String(index * 5).padStart(2, "0"));
  const current = time.slice(3);
  return current === "" || steps.includes(current) ? steps : [...steps, current].sort();
}
