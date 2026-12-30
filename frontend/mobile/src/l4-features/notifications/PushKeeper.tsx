// Keeps this phone's push in step with the login, for as long as the app runs (A1.21). Mounted once, in the root, and
// it draws nothing: signing in and out never wait for it.
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";

import { connection } from "../../lib/connection";
import { useMe } from "../auth/use-me";
import { opensNotifications } from "./push";
import { usePush } from "./push-store";
import { followAccount, wakePush } from "./registration";

export function PushKeeper() {
  const { data } = useMe();
  /** Undefined while it is not known, such as at a start without a connection. */
  const account = data === undefined ? undefined : (data?.id ?? null);
  useEffect(() => {
    if (account !== undefined) followAccount(account);
  }, [account]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") wakePush();
    });
    const offReturn = connection.onReturn(wakePush);
    return () => {
      subscription.remove();
      offReturn();
    };
  }, []);

  // A pressed push: while the app is open, from the background, and the one that started the app. The signed-in gate
  // opens the page, at once or after signing in.
  const pressed = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!pressed) return;
    if (opensNotifications(pressed.notification.request.content.data)) usePush.setState({ wanted: true });
    Notifications.clearLastNotificationResponse();
  }, [pressed]);
  return null;
}
