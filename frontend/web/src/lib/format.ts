/**
 * Number formatting shared by screens. No browser APIs here: the Android rebuild reuses this file.
 */

const CURRENCY_SYMBOLS: Record<string, string> = { MYR: "RM" };

/**
 * A fee in minor units as shown on cards: "RM 12", "RM 12.50"; null when the activity is free,
 * so the caller shows its translated "free" label.
 */
export function formatPrice(minorUnits: number, currency: string): string | null {
  if (minorUnits <= 0) return null;
  const whole = minorUnits % 100 === 0;
  const amount = whole ? String(minorUnits / 100) : (minorUnits / 100).toFixed(2);
  return `${CURRENCY_SYMBOLS[currency] ?? currency} ${amount}`;
}
