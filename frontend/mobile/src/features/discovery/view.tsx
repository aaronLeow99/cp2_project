import { Pressable, StyleSheet, Text } from "react-native";

export function Action({ label, onPress, disabled, selected }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }}
    disabled={disabled} onPress={onPress} style={[styles.button, selected && styles.selected]}>
    <Text style={[styles.buttonText, selected && styles.selectedText]}>{label}</Text>
  </Pressable>;
}

export function displayTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: "#f5f5ef" },
  content: { padding: 20, gap: 14 },
  contentHeader: { gap: 12 },
  account: { color: "#20503b", padding: 12, fontWeight: "700", textDecorationLine: "underline" },
  heading: { color: "#192e24", fontSize: 28, fontWeight: "700" },
  card: { backgroundColor: "#fff", borderColor: "#dbe4da", borderWidth: 1, borderRadius: 16, padding: 16, gap: 9 },
  title: { color: "#192e24", fontSize: 18, fontWeight: "700" },
  text: { color: "#45584c", fontSize: 15, lineHeight: 22 },
  label: { color: "#192e24", fontSize: 14, fontWeight: "700" },
  error: { color: "#8e302b", fontSize: 15 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: { flex: 1, minWidth: 104, borderColor: "#bfcfc0", borderWidth: 1, borderRadius: 8, minHeight: 44, padding: 9, color: "#192e24" },
  button: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, borderColor: "#bfcfc0", borderWidth: 1 },
  selected: { backgroundColor: "#20503b", borderColor: "#20503b" },
  buttonText: { color: "#20503b", fontWeight: "700" },
  selectedText: { color: "#fff" },
});
