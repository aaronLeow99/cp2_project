import { useEffect, useState } from "react";
import { Button, StyleSheet, Text, View } from "react-native";
import { fetchReadiness } from "@gatherx/api-client";

const baseUrl = "http://127.0.0.1:8000";

export default function ReadinessScreen() {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Checking services…");

  useEffect(() => {
    const controller = new AbortController();
    fetchReadiness(baseUrl, controller.signal)
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setStatus("API unavailable");
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.heading}>GatherX service status</Text>
      <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>
      <Button
        title="Retry"
        onPress={() => {
          setStatus("Checking services…");
          setAttempt((value) => value + 1);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  heading: { fontSize: 24, fontWeight: "600" },
  status: { marginVertical: 16, fontSize: 16 },
});
