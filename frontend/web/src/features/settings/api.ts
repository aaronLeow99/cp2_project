import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { matchLocale } from "@gatherx/i18n/metadata";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { api, browserMutation, restoreSession, type Profile, type Schemas } from "../../lib/api";
import { applyDisplay } from "../../lib/display";
import { AppError } from "../../lib/errors";
import { forgetSession, sessionKeys, useSession } from "../auth/api";
import { ACCOUNT_DELETED } from "../auth/next";
import { isCurrentAccount, privateKey, setBrowserSession } from "../auth/session-cache";
import { clearClosedOffers } from "../notifications/closed-offers";
import { profileKeys, profileViews } from "../profile/keys";
import { recommendKeys } from "../recommend/api";

export type Settings = Schemas["Settings"];
/**
 * Send only the fields that change. Only `browse_region_id` accepts null (all of Malaysia,
 * ADR 0027); the API refuses null for the other fields.
 */
type SettingsPatch = {
  [K in keyof Schemas["SettingsPatch"]]?: K extends "browse_region_id"
    ? Schemas["SettingsPatch"][K]
    : NonNullable<Schemas["SettingsPatch"][K]>;
};

export const settingsKeys = { mine: ["settings"] as const };

/** The user's display settings; `locale` is null until one is saved (follow the browser). */
export async function getSettings(): Promise<Settings> {
  const { data } = await api.GET("/api/v1/users/me/settings");
  if (!data) throw new AppError("errors:settings.loadFailed");
  return data;
}

export function settingsOptions(account?: string) {
  return queryOptions({
    queryKey: privateKey(account, ...settingsKeys.mine),
    queryFn: getSettings,
    staleTime: 300_000,
  });
}

export function useSettings() {
  const account = useSession().data?.id;
  return useQuery({ ...settingsOptions(account), enabled: Boolean(account) });
}

/**
 * Applies the saved theme and language in the signed-in shell, and keeps the copy that the next
 * load starts from (lib/display.ts). The API is the source of truth (owner, T-W1.07).
 */
export function useApplySettings() {
  const account = useSession(false).data?.id;
  const { data, errorUpdateCount } = useSettings();
  const [readyAccount, setReadyAccount] = useState<string>();
  const [failedAccount, setFailedAccount] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!data || !account) return;
    let active = true;
    void applyDisplay({ theme: data.theme, locale: data.locale ?? null }).then(
      (applied) => {
        if (active && applied) setReadyAccount(account);
      },
      () => {
        if (active) setFailedAccount(account);
      },
    );
    return () => {
      active = false;
    };
  }, [account, attempt, data]);
  return {
    // A previous settings error already showed the shell with cached display preferences.
    // Keep it mounted while a later focus refetch tries to recover those settings.
    pending: Boolean(account && readyAccount !== account && errorUpdateCount === 0),
    failed: Boolean(account && failedAccount === account),
    retry: () => {
      setFailedAccount(undefined);
      setAttempt((value) => value + 1);
    },
  };
}

function saveSettings(patch: SettingsPatch, isCurrent: () => boolean): Promise<Settings> {
  return browserMutation(async (headers) => {
    if (!isCurrent()) throw new AppError("errors:settings.saveFailed");
    const { data } = await api.PATCH("/api/v1/users/me/settings", { body: patch, headers });
    if (!data) throw new AppError("errors:settings.saveFailed");
    return data;
  });
}

/**
 * Saves a choice at once and shows it at once; if the request fails the previous value comes
 * back (owner, T-W1.07 Q8). The first save also stores the language shown, so a user who only
 * changes the theme keeps their language (Q3).
 */
export function useSaveSettings() {
  const account = useSession().data?.id;
  const settingsKey = privateKey(account, ...settingsKeys.mine);
  const client = useQueryClient();
  const { i18n } = useTranslation();
  const mutation = useMutation({
    mutationFn: (patch: SettingsPatch) =>
      saveSettings(patch, () => isCurrentAccount(client, account)),
    onMutate: async (patch: SettingsPatch) => {
      await client.cancelQueries({ queryKey: settingsKey });
      const previous = client.getQueryData<Settings>(settingsKey);
      if (previous && isCurrentAccount(client, account)) {
        client.setQueryData<Settings>(settingsKey, { ...previous, ...patch });
      }
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous && isCurrentAccount(client, account))
        client.setQueryData(settingsKey, context.previous);
    },
    onSuccess: (saved, patch) => {
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData(settingsKey, saved);
      if (patch.profile_visibility)
        void client.invalidateQueries({ queryKey: profileViews(account) });
      if (Object.hasOwn(patch, "browse_region_id")) {
        void client.invalidateQueries({ queryKey: privateKey(account, ...recommendKeys.list) });
        void client.invalidateQueries({ queryKey: privateKey(account, "activities") });
      }
    },
  });
  const save = (patch: SettingsPatch, options?: { onSuccess?: () => void }) => {
    const current = client.getQueryData<Settings>(settingsKey);
    const first = !current?.locale && !patch.locale;
    mutation.mutate(first ? { locale: matchLocale([i18n.language]), ...patch } : patch, options);
  };
  return { ...mutation, save };
}

const TOO_SOON = "settings:username.tooSoon";

/**
 * Changes the username. The answer is the whole profile, so the sidebar and the links to the own
 * profile use the new name at once; everything else that may show the old name loads again.
 */
export function useChangeUsername() {
  const account = useSession().data?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: (username: string) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("settings:username.failed");
        const { data, error } = await api.PUT("/api/v1/users/me/username", {
          body: { username },
          headers,
        });
        if (data) return data;
        const code = apiErrorCode(error);
        // Also a reserved name or a name someone else gave up: the backend does not say which.
        if (code === "USERNAME_TAKEN") throw new AppError("errors:onboarding.usernameTaken");
        if (code === "USERNAME_CHANGE_TOO_SOON") throw new AppError(TOO_SOON);
        throw new AppError("settings:username.failed");
      }),
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey: sessionKeys.session });
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData(sessionKeys.session, saved);
      void client.invalidateQueries({ queryKey: privateKey(account) });
    },
    onError: (error) => {
      // Changed on another device: the profile has the day of the next change.
      if (error instanceof AppError && error.key === TOO_SOON)
        void client.invalidateQueries({ queryKey: sessionKeys.session });
    },
  });
}

export const WRONG_PASSWORD = "settings:password.wrong";
const TOO_MANY = "settings:password.tooMany";

/** Changes the password. This login stays and the backend ends every other one (INV-30). */
export function useChangePassword() {
  const account = useSession().data?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ current, password }: { current: string; password: string }) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("settings:password.failed");
        const { error, response } = await api.POST("/api/v1/auth/change-password", {
          body: { current_password: current, new_password: password },
          headers,
        });
        if (response.status === 204) return;
        // Five attempts in 15 minutes.
        if (response.status === 429) throw new AppError(TOO_MANY);
        if (apiErrorCode(error) === "WRONG_PASSWORD") throw new AppError(WRONG_PASSWORD);
        throw new AppError("settings:password.failed");
      }),
  });
}

/** The person still hosts these activities (409): each one is cancelled or ends first (ADR 0028). */
export class HostingNotEnded extends AppError {
  constructor(readonly activities: Schemas["HostingNotEndedEnvelope"]["activities"]) {
    super("settings:delete.hosting.title");
  }
}

/**
 * Deletes the account for good (ADR 0028). After it this device keeps nothing of the account: the
 * login, the answers of the API, the drafts, an invitation, the closed offers and the display
 * settings. The guard then opens the sign-in page, which says that the account is deleted.
 */
export function useDeleteAccount() {
  const account = useSession().data?.id;
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (password: string) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("settings:delete.failed");
        const { error, response } = await api.DELETE("/api/v1/users/me", {
          body: { password },
          headers,
        });
        if (response.status === 204) return;
        // The same five attempts in 15 minutes as for changing the password.
        if (response.status === 429) throw new AppError(TOO_MANY);
        if (apiErrorCode(error) === "WRONG_PASSWORD") throw new AppError(WRONG_PASSWORD);
        if (error && "activities" in error) throw new HostingNotEnded(error.activities);
        throw new AppError("settings:delete.failed");
      }),
    onSuccess: async () => {
      // Before the login goes, so that the guard knows why it is gone.
      await navigate("/settings/account/delete", { replace: true, state: ACCOUNT_DELETED });
      forgetSession(client);
      clearClosedOffers();
    },
    onError: async (cause) => {
      const clear = cause instanceof AppError && cause.key !== "settings:delete.failed";
      if (clear) return;
      // No answer, or an expired login: it is not known whether the account is gone. Without a login
      // the guard opens the sign-in page, which claims nothing.
      const profile = await restoreSession().catch(() => undefined);
      if (profile === null && isCurrentAccount(client, account)) setBrowserSession(client, null);
    },
  });
}

export type ProfileImage = "avatar" | "banner";
const imagePaths = {
  avatar: "/api/v1/users/me/avatar",
  banner: "/api/v1/users/me/banner",
} as const;

export function useChangeProfileImage(kind: ProfileImage) {
  const account = useSession().data?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: Blob | null) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("settings:images.saveFailed");
        const path = imagePaths[kind];
        if (!file) {
          const { response } = await api.DELETE(path, { headers });
          if (!response.ok) throw new AppError("settings:images.removeFailed");
          return null;
        }
        const { data, response } = await api.POST(path, {
          headers,
          body: { file: "upload" },
          bodySerializer: () => {
            const form = new FormData();
            form.set("file", file, "upload");
            return form;
          },
        });
        if (response.status === 413) throw new AppError("settings:images.tooLarge");
        if (response.status === 415) throw new AppError("settings:images.unsupported");
        if (!data) throw new AppError("settings:images.saveFailed");
        return data.url;
      }),
    onSuccess: async (url) => {
      if (!isCurrentAccount(client, account)) return;
      const username = client.getQueryData<Profile>(sessionKeys.session)?.username;
      if (username) {
        const key = profileKeys(account, username).header;
        await client.cancelQueries({ queryKey: key });
        if (isCurrentAccount(client, account)) {
          client.setQueryData<Schemas["ProfileView"] | null>(key, (view) =>
            view ? { ...view, [kind === "avatar" ? "avatar_url" : "banner_url"]: url } : view,
          );
        }
      }
    },
  });
}
