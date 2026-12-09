export function formatActivityFee(minorUnits: number, currency: string, locale?: string): string {
  if (minorUnits === 0) return "Free";

  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(minorUnits / 10 ** digits);
}
