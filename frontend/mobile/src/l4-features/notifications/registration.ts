// This phone and the server for push.ts (A1.21): Android's permission and channel, Expo's number for the phone, and
// the device list of the API.
import { createApiClient } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { AppError } from "../../lib/errors";
import { i18next } from "../../lib/i18n";
import { apiUrl, mobileSession, pushRegistrationKey } from "../auth/session";
import { request } from "../auth/transport";
import { createPush, within, type Permission, type PhoneMemory, type Registration } from "./push";
import { usePush } from "./push-store";

/** The channel every push names (ADR 0022 addendum). A phone shows nothing for a channel it does not have. */
const CHANNEL = "activity-updates";
/** Stays when the login goes, unlike the registration (auth/session.ts). */
const MEMORY = "gatherx.push-phone";
/** Neither Expo nor Google has a time limit of its own here. */
const TOKEN_LIMIT = 30_000;
const TURN_OFF_LIMIT = 20_000;

const api = createApiClient(apiUrl);

async function readJson(key: string): Promise<unknown> {
  const raw = await SecureStore.getItemAsync(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

async function readRegistration(): Promise<Registration | null> {
  const saved = await readJson(pushRegistrationKey);
  if (typeof saved === "object" && saved !== null && "userId" in saved && typeof saved.userId === "string"
    && "deviceId" in saved && typeof saved.deviceId === "string") return { userId: saved.userId, deviceId: saved.deviceId };
  return null;
}

async function readMemory(): Promise<PhoneMemory> {
  const saved = await readJson(MEMORY);
  if (saved === null) return {};
  // Not readable: the number may be anyone's, so it is turned off first.
  if (typeof saved !== "object") return { live: "" };
  return {
    live: "live" in saved && typeof saved.live === "string" ? saved.live : undefined,
    asked: "asked" in saved && saved.asked === true,
  };
}

function projectId(): string {
  const eas: unknown = Constants.expoConfig?.extra?.eas;
  const id = typeof eas === "object" && eas !== null && "projectId" in eas ? eas.projectId : undefined;
  if (typeof id !== "string" || !id) throw new AppError("notifications:push.noProject");
  return id;
}

/** Before Android's question and before a number: without the channel a push would not be shown. */
const makeChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, {
    name: i18next.t("notifications:push.channel"), importance: Notifications.AndroidImportance.DEFAULT,
  });
const permission = ({ granted, canAskAgain }: Permission): Permission => ({ granted, canAskAgain });
const late = () => {
  throw new AppError("notifications:push.tokenFailed");
};

const push = createPush({
  phone: {
    permission: async () => permission(await Notifications.getPermissionsAsync()),
    async ask() {
      await makeChannel();
      return permission(await Notifications.requestPermissionsAsync());
    },
    async token() {
      await makeChannel();
      const options = { projectId: projectId() };
      try {
        return (await within(Notifications.getExpoPushTokenAsync(options), TOKEN_LIMIT, late)).data;
      } catch {
        throw new AppError("notifications:push.tokenFailed");
      }
    },
    async turnOff() {
      // In this order: otherwise expo-notifications gives Expo a new address for the same number the next time it loads.
      await Notifications.setAutoServerRegistrationEnabledAsync(false);
      await within(Notifications.unregisterForNotificationsAsync(), TURN_OFF_LIMIT, late);
    },
  },
  server: {
    async register(token) {
      const { data, error, response } = await mobileSession.withAccessToken((access) => request((signal) =>
        api.POST("/api/v1/devices", {
          body: { expo_token: token }, headers: { Authorization: `Bearer ${access}` }, credentials: "omit", signal,
        }),
      ));
      if (response.status === 409 && apiErrorCode(error) === "DEVICE_REGISTRATION_CONFLICT") return "taken";
      if (!data) throw new AppError("notifications:push.enableFailed");
      return { id: data.id };
    },
    async revoke(deviceId) {
      const { response } = await mobileSession.withAccessToken((access) => request((signal) =>
        api.DELETE("/api/v1/devices/{device_id}", {
          params: { path: { device_id: deviceId } }, headers: { Authorization: `Bearer ${access}` }, credentials: "omit", signal,
        }),
      ));
      if (response.status !== 204 && response.status !== 404) throw new AppError("notifications:push.disableFailed");
    },
  },
  memory: { read: readMemory, write: (memory) => SecureStore.setItemAsync(MEMORY, JSON.stringify(memory)) },
  registration: {
    read: readRegistration,
    write: (saved) => SecureStore.setItemAsync(pushRegistrationKey, JSON.stringify(saved)),
    clear: () => SecureStore.deleteItemAsync(pushRegistrationKey),
  },
  report: (status, canAskAgain = false) => usePush.setState({ status, canAskAgain }),
});

const android = Platform.OS === "android";

// A push that arrives while the app is open is shown like any other, but not when nobody is signed in.
Notifications.setNotificationHandler({
  handleNotification: async () => {
    const shown = push.maybeSignedIn();
    return { shouldShowBanner: shown, shouldShowList: shown, shouldPlaySound: false, shouldSetBadge: false };
  },
});

/** The registration of this phone for `userId`, which a new password keeps (users.revoke_other_devices). */
export async function registeredDevice(userId: string): Promise<string | undefined> {
  const saved = await readRegistration();
  return saved?.userId === userId ? saved.deviceId : undefined;
}

export function followAccount(userId: string | null): void {
  // A question that is still open was for the account before.
  usePush.setState({ offered: false });
  if (android) void push.follow(userId);
}
export const wakePush = (): void => void (android && push.wake());
/** Resolves to false when Android's question was refused; an AppError says what else went wrong. */
export const turnOnPush = async (userId: string): Promise<boolean> => {
  if (!android) throw new AppError("notifications:push.androidOnly");
  return push.turnOn(userId);
};
export const signOutPush = async (userId: string): Promise<boolean> => !android || push.signOut(userId);

/** After the first place or waitlist: our own question, once per phone (owner, 2026-12-27). */
export async function offerPush(): Promise<void> {
  if (android && (await push.mayOffer().catch(() => false))) usePush.setState({ offered: true });
}
