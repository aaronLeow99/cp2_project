// The app's one socket and the hook that listens to it. The ticket is asked for with the Bearer
// token and the refresh token in the body, as docs/api/websocket.md describes for the app; it stays
// in memory and is never logged.
import { useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";

import { connection } from "../../lib/connection";
import { api } from "../auth/authorized";
import { apiUrl, mobileSession } from "../auth/session";
import { request } from "../auth/transport";
import { Realtime, type RealtimeListener, type Socket } from "./socket";

/** The login the last ticket was for: a late close must not end a newer one. */
let login = 0;

async function ticket(): Promise<string | null> {
  const { data } = await mobileSession.withSession(({ accessToken, refreshToken }) =>
    request((signal) =>
      api.POST("/api/v1/ws-tickets", {
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "omit",
        signal,
        body: { refresh_token: refreshToken },
      }),
    ),
  );
  login = mobileSession.version();
  return data?.ticket ?? null;
}

const realtime = new Realtime({
  ticket,
  open: (value) => new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws/me?ticket=${encodeURIComponent(value)}`) as unknown as Socket,
  ended: () => mobileSession.end(login),
});

AppState.addEventListener("change", (state) => realtime.setForeground(state === "active"));
connection.onReturn(() => realtime.retryNow());

/** Calls `listener` for every live update, and with "resumed" after each connection, while mounted. */
export function useRealtime(listener: RealtimeListener): void {
  const onUpdate = useEffectEvent(listener);
  useEffect(() => realtime.subscribe((update) => onUpdate(update)), []);
}
