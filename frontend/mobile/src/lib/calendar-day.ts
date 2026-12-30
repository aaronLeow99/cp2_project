// Names of days and months. Android's Hermes knows Chinese as "zh" and "zh-Hans-CN" but not as
// "zh-CN": given that, Intl silently answers in American English. The shared formatter passes the
// app's locale on to Intl, so Chinese goes in under the name that Hermes knows. Other languages are the same.
import { calendarDayFormatter as shared } from "@gatherx/i18n/time";

type Locale = Parameters<typeof shared>[0];

export function calendarDayFormatter(locale: Locale, options: Intl.DateTimeFormatOptions): (day: string) => string {
  return shared(locale === "zh-CN" ? ("zh-Hans-CN" as Locale) : locale, options);
}
