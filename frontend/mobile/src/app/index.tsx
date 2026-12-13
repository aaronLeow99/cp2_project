import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { Profile } from "../features/auth/controller";
import { mobileSession } from "../features/auth/session";
import { disablePush, enablePush, pushIsEnabled } from "../features/notifications/registration";

export default function AuthenticationScreen() {
  const [registering, setRegistering] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pushEnabled, setPushEnabled] = useState(false);
  const action = useRef(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    function restore() {
      const version = action.current;
      void mobileSession.restore()
        .then((data) => { if (active && version === action.current) setProfile(data); })
        .catch((error: Error) => { if (active && version === action.current) setMessage(error.message); })
        .finally(() => { if (active) setLoading(false); });
    }
    restore();
    const state = AppState.addEventListener("change", (next) => {
      if (next === "active") restore();
    });
    return () => { active = false; state.remove(); };
  }, []));

  const userId = profile?.id;
  useEffect(() => {
    let active = true;
    setPushEnabled(false);
    if (userId) void pushIsEnabled(userId).then((enabled) => {
      if (active) setPushEnabled(enabled);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);

  async function submit() {
    if (busy || loading) return;
    const address = email.trim();
    if (!address || !password || (registering && (!name.trim() || password.length < 12))) {
      setMessage(registering ? "Enter a name, email and a password of at least 12 characters." : "Enter your email and password.");
      return;
    }
    action.current++;
    setBusy(true);
    setMessage("");
    try {
      if (registering) {
        await mobileSession.register({ email: address, password, display_name: name.trim() });
        setRegistering(false);
        setMessage("Registration submitted. Sign in with your email and password.");
      } else {
        setProfile(await mobileSession.signIn({ email: address, password }));
      }
      setPassword("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    action.current++;
    setBusy(true);
    setMessage("");
    try {
      const pushRevoked = userId ? await disablePush(userId).then(() => true, () => false) : true;
      const revoked = await mobileSession.signOut();
      setProfile(null);
      setEmail("");
      if (!revoked || !pushRevoked) setMessage("Signed out on this device. Some server changes could not be completed.");
    } catch {
      setMessage("Could not clear the session on this device. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function updatePush() {
    if (!userId || busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (pushEnabled) await disablePush(userId);
      else await enablePush(userId);
      setPushEnabled(!pushEnabled);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update push notifications.");
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || loading;
  return (
    <SafeAreaView style={styles.shell}>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.brand}>GatherX</Text>
          <Link href="/status" style={styles.link}>System status</Link>
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>
            {profile ? `Welcome, ${profile.display_name}` : registering ? "Create your account" : "Sign in to GatherX"}
          </Text>
          {profile ? (
            <>
              <Text style={styles.text}>{profile.email}</Text>
              <Link href="/activities" style={[styles.link, styles.secondary]}>Discover activities</Link>
              <Pressable accessibilityRole="button" disabled={disabled} onPress={() => { void updatePush(); }}>
                <Text style={[styles.link, styles.secondary]}>{pushEnabled ? "Turn off push notifications" : "Enable push notifications"}</Text>
              </Pressable>
            </>
          ) : (
            <>
              {registering && (
                <>
                  <Text style={styles.label}>Display name</Text>
                  <TextInput accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={100} style={styles.input} editable={!disabled} />
                </>
              )}
              <Text style={styles.label}>Email address</Text>
              <TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail}
                style={styles.input} editable={!disabled} keyboardType="email-address"
                autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={254} />
              <Text style={styles.label}>Password</Text>
              <TextInput accessibilityLabel="Password" value={password} onChangeText={setPassword}
                style={styles.input} editable={!disabled} secureTextEntry autoCapitalize="none"
                autoComplete={registering ? "new-password" : "current-password"} maxLength={128} />
              {registering && <Text style={styles.text}>Use at least 12 characters.</Text>}
            </>
          )}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
            style={[styles.action, disabled && styles.disabled]} onPress={profile ? leave : submit}>
            <Text style={styles.actionText}>{disabled ? "Please wait…" : profile ? "Sign out" : registering ? "Create account" : "Sign in"}</Text>
          </Pressable>
          {!profile && (
            <Pressable accessibilityRole="button" disabled={disabled} onPress={() => {
              setRegistering(!registering);
              setPassword("");
              setMessage("");
            }}>
              <Text style={[styles.link, styles.secondary]}>{registering ? "Already have an account? Sign in" : "Create an account"}</Text>
            </Pressable>
          )}
          {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: "#f5f5ef" },
  screen: { flexGrow: 1, padding: 24, justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  brand: { color: "#192e24", fontSize: 23, fontWeight: "700" },
  card: { backgroundColor: "#fff", borderColor: "#dbe4da", borderWidth: 1, borderRadius: 20, padding: 24 },
  heading: { color: "#192e24", fontSize: 28, fontWeight: "700", marginBottom: 20 },
  label: { color: "#192e24", fontSize: 15, fontWeight: "600", marginBottom: 5 },
  input: { color: "#192e24", borderWidth: 1, borderColor: "#bfcfc0", backgroundColor: "#fafbf9", borderRadius: 9, padding: 11, marginBottom: 13 },
  text: { color: "#45584c", fontSize: 14 },
  action: { backgroundColor: "#20503b", borderRadius: 9, padding: 13, marginTop: 16, alignItems: "center" },
  actionText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  disabled: { opacity: 0.65 },
  link: { color: "#20503b", textDecorationLine: "underline", fontSize: 14, fontWeight: "600" },
  secondary: { marginTop: 16, textAlign: "center" },
  message: { color: "#354b3f", fontSize: 14, marginTop: 14 },
});
