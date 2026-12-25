import { createApiClient } from "@gatherx/api-client";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { i18next } from "../../lib/i18n";
import { AppError } from "../../lib/errors";
import { apiUrl, mobileSession, pushRegistrationKey } from "../auth/session";
import { request } from "../auth/transport";

const api = createApiClient(apiUrl);

async function notifications() {
  const module = await import("expo-notifications");
  module.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
    }),
  });
  return module;
}

function projectId(): string {
  const eas: unknown = Constants.expoConfig?.extra?.eas;
  const configured = Constants.easConfig?.projectId ?? (
    typeof eas === "object" && eas !== null && "projectId" in eas ? eas.projectId : undefined
  );
  if (typeof configured !== "string" || !configured) {
    throw new AppError("notifications:push.noProject");
  }
  return configured;
}

export async function registeredDevice(userId: string): Promise<string | undefined> {
  const raw = await SecureStore.getItemAsync(pushRegistrationKey);
  if (raw === null) return undefined;
  let registration: unknown;
  try {
    registration = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof registration === "object" && registration !== null && "userId" in registration
    && registration.userId === userId && "deviceId" in registration
    && typeof registration.deviceId === "string") return registration.deviceId;
  return undefined;
}

async function revoke(deviceId: string): Promise<void> {
  const { response } = await mobileSession.withAccessToken((token) => request((signal) =>
    api.DELETE("/api/v1/devices/{device_id}", {
      params: { path: { device_id: deviceId } }, headers: { Authorization: `Bearer ${token}` },
      credentials: "omit", signal,
    }),
  ));
  if (response.status !== 204 && response.status !== 404) {
    throw new AppError("notifications:push.disableFailed");
  }
}

export async function pushIsEnabled(userId: string): Promise<boolean> {
  const enabled = Platform.OS === "android" && Boolean(await registeredDevice(userId));
  if (enabled) await notifications();
  return enabled;
}

export async function disablePush(userId: string): Promise<void> {
  const id = await registeredDevice(userId);
  if (!id) return;
  await revoke(id);
  await SecureStore.deleteItemAsync(pushRegistrationKey);
}

export async function enablePush(userId: string): Promise<void> {
  if (Platform.OS !== "android") throw new AppError("notifications:push.androidOnly");
  const project = projectId();
  const Notifications = await notifications().catch(() => {
    throw new AppError("notifications:push.rebuild");
  });
  await Notifications.setNotificationChannelAsync("activity-updates", {
    name: i18next.t("notifications:push.channel"), importance: Notifications.AndroidImportance.DEFAULT,
  });
  const existing = await Notifications.getPermissionsAsync();
  if (!existing.granted && !(await Notifications.requestPermissionsAsync()).granted) {
    throw new AppError("notifications:push.permission");
  }
  let expoToken: string;
  try {
    expoToken = (await Notifications.getExpoPushTokenAsync({ projectId: project })).data;
  } catch {
    throw new AppError("notifications:push.tokenFailed");
  }
  const { data } = await mobileSession.withAccessToken((token) => request((signal) =>
    api.POST("/api/v1/devices", {
      body: { expo_token: expoToken }, headers: { Authorization: `Bearer ${token}` },
      credentials: "omit", signal,
    }),
  ));
  if (!data) throw new AppError("notifications:push.enableFailed");
  try {
    await SecureStore.setItemAsync(pushRegistrationKey, JSON.stringify({ userId, deviceId: data.id }));
  } catch {
    await revoke(data.id).catch(() => undefined);
    throw new AppError("notifications:push.saveFailed");
  }
}
