// The display part of GET /api/v1/users/me/settings: saved UI language and theme (A1.01).
import { createApiClient } from "@gatherx/api-client";
import type { Locale } from "@gatherx/i18n/metadata";

import { AppError } from "../../lib/errors";
import { themePreference, type ThemePreference } from "../../lib/preferences";
import { apiUrl, mobileSession } from "../auth/session";
import { request } from "../auth/transport";

const api = createApiClient(apiUrl);

export type DisplaySettings = { locale: Locale | null; theme: ThemePreference };

export async function fetchDisplaySettings(signal?: AbortSignal): Promise<DisplaySettings> {
  const { data } = await mobileSession.withAccessToken((token) =>
    request(
      (active) =>
        api.GET("/api/v1/users/me/settings", {
          headers: { Authorization: `Bearer ${token}` },
          credentials: "omit",
          signal: active,
        }),
      signal,
    ),
  );
  if (!data) throw new AppError("errors:settings.loadFailed");
  return { locale: data.locale ?? null, theme: themePreference(data.theme) };
}
