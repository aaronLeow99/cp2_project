// The user's settings: language and theme (A1.01), optional emails and default reminders (A1.06).
import { AppError } from "../../lib/errors";
import { api, authorized } from "../auth/authorized";
import type { Settings, SettingsPatch } from "./patch";

export async function fetchSettings(signal?: AbortSignal): Promise<Settings> {
  const { data } = await authorized((auth) => api.GET("/api/v1/users/me/settings", auth), signal);
  if (!data) throw new AppError("errors:settings.loadFailed");
  return data;
}

export async function saveSettings(patch: SettingsPatch): Promise<Settings> {
  const { data } = await authorized((auth) => api.PATCH("/api/v1/users/me/settings", { body: patch, ...auth }));
  if (!data) throw new AppError("errors:settings.saveFailed");
  return data;
}
