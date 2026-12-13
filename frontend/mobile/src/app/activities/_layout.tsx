import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Redirect, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { SessionRequired } from "../../features/auth/controller";
import { mobileSession } from "../../features/auth/session";
import { Action, styles } from "../../features/discovery/view";

export const unstable_settings = { initialRouteName: "index" };

export default function ActivitiesLayout() {
  const [state, setState] = useState<"loading" | "signed-in" | "signed-out" | "error">("loading");
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false } },
    queryCache: new QueryCache({ onError: (error) => {
      if (error instanceof SessionRequired) setState("signed-out");
    } }),
  }));

  useEffect(() => {
    if (state !== "loading") return;
    let active = true;
    void mobileSession.restore().then((profile) => {
      if (active) setState(profile ? "signed-in" : "signed-out");
    }).catch(() => {
      if (active) setState("error");
    });
    return () => { active = false; };
  }, [state]);

  if (state === "signed-out") return <Redirect href="/" />;
  if (state !== "signed-in") {
    return <View style={[styles.shell, styles.content]}>
      {state === "loading" ? <ActivityIndicator accessibilityLabel="Checking your session" /> : <>
        <Text style={styles.error}>Could not check your session.</Text>
        <Action label="Try again" onPress={() => setState("loading")} />
      </>}
    </View>;
  }
  return <QueryClientProvider client={client}>
    <Stack>
      <Stack.Screen name="index" options={{ title: "Discover" }} />
      <Stack.Screen name="my-rsvps" options={{ title: "My RSVPs" }} />
      <Stack.Screen name="[id]" options={{ title: "Activity" }} />
    </Stack>
  </QueryClientProvider>;
}
