import { Stack } from "expo-router";

export default function RootLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="activities" />
      <Stack.Screen name="status" options={{ title: "System status", headerShown: true }} />
    </Stack>
  );
}
