import type { components } from "@gatherx/api-client";

import { AppError } from "../../lib/errors";
import { api, authorized } from "../auth/authorized";
import { apiUrl } from "../auth/session";
import { dataUri, isMediaPath, noPicture, uploadError, type ProfileImage } from "./images";

type Schemas = components["schemas"];
export type ProfileView = Schemas["ProfileView"];
export type HistoryItem = Schemas["HistoryItem"];
export type ProfileStats = Schemas["ProfileStats"];

/** Every cached part of every profile. */
export const profileKey = ["profile-view"] as const;

/** Real usernames only: "me" has its own endpoint. */
const USERNAME = /^[a-z0-9_]{3,20}$/;
/** A picture may take longer than a normal answer on a slow network. */
const UPLOAD_MS = 60_000;

/** The profile as its owner lets this user see it; null when it is missing or not for them. */
export async function readProfile(username: string, signal?: AbortSignal): Promise<ProfileView | null> {
  if (!USERNAME.test(username)) return null;
  const { data, response } = await authorized((auth) => api.GET("/api/v1/users/{username}", { params: { path: { username } }, ...auth }), signal);
  if (response.status === 404) return null;
  if (!data) throw new AppError("profile:loadFailed");
  return data;
}

export async function readHistory(username: string, cursor?: string, signal?: AbortSignal): Promise<Schemas["HistoryPage"] | null> {
  const { data, response } = await authorized(
    (auth) => api.GET("/api/v1/users/{username}/history", { params: { path: { username }, query: { cursor } }, ...auth }),
    signal,
  );
  if (response.status === 404) return null;
  if (!data) throw new AppError("profile:loadFailed");
  return data;
}

export async function readStats(username: string, signal?: AbortSignal): Promise<ProfileStats | null> {
  const { data, response } = await authorized((auth) => api.GET("/api/v1/users/{username}/stats", { params: { path: { username } }, ...auth }), signal);
  if (response.status === 404) return null;
  if (!data) throw new AppError("profile:loadFailed");
  return data;
}

/** A profile picture as text for <Image>; null when it is gone or not for this user. */
export async function readImage(path: string, signal?: AbortSignal): Promise<string | null> {
  if (!isMediaPath(path)) return null;
  const { data, response: answer } = await authorized(async (auth) => {
    const response = await fetch(`${apiUrl.replace(/\/+$/, "")}${path}`, auth);
    return { response, data: response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined };
  }, signal);
  return data ? dataUri(data) : noPicture(answer.status);
}

export async function saveProfile(body: { display_name: string; bio: string }): Promise<Schemas["Profile"]> {
  const { data } = await authorized((auth) => api.PATCH("/api/v1/users/me", { body, ...auth }));
  if (!data) throw new AppError("profile:edit.failed");
  return data;
}

export async function saveHomeArea(home_area_id: string): Promise<Schemas["Profile"]> {
  const { data } = await authorized((auth) => api.PATCH("/api/v1/users/me", { body: { home_area_id }, ...auth }));
  if (!data) throw new AppError("errors:settings.homeAreaFailed");
  return data;
}

const PATHS = { avatar: "/api/v1/users/me/avatar", banner: "/api/v1/users/me/banner" } as const;

/** Uploads a picture, or removes the current one (null). The answer is its new path. */
export async function changeImage(kind: ProfileImage, file: Blob | null): Promise<string | null> {
  if (!file) {
    const { response } = await authorized((auth) => api.DELETE(PATHS[kind], auth));
    if (!response.ok) throw new AppError("settings:images.removeFailed");
    return null;
  }
  const { data, response } = await authorized(
    (auth) =>
      api.POST(PATHS[kind], {
        body: { file: "upload" },
        bodySerializer: () => {
          const form = new FormData();
          form.append("file", file as never);
          return form;
        },
        ...auth,
      }),
    undefined,
    UPLOAD_MS,
  );
  if (!data) throw new AppError(uploadError(response.status));
  return data.url;
}
