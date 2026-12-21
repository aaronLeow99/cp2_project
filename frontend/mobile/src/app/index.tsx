// Sign in and register (A1.01 moves it onto the kit and i18n; A1.02 rebuilds it). A signed-in
// user goes straight to Explore.
import { useQueryClient } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import { useState } from "react";

import { mobileSession } from "../features/auth/session";
import { useMe } from "../features/auth/use-me";
import { errorKey, type TranslationKey } from "../lib/errors";
import { useAppTranslation } from "../lib/i18n";
import { useNotice } from "../lib/notice-store";
import { meKey } from "../lib/query";
import { AppText, Button, Card, Loading, Notice, Row, Screen, TextField } from "../ui";

export default function SignInScreen() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const me = useMe();
  const notice = useNotice();
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ key: TranslationKey; tone: "info" | "error" } | null>(null);

  if (me.data) return <Redirect href="/explore" />;
  if (me.isPending) return <Loading fill label={t("common:checkingSession")} />;

  function show(key: TranslationKey, tone: "info" | "error" = "error") {
    notice.clear();
    setMessage({ key, tone });
  }

  async function submit() {
    if (busy) return;
    const address = email.trim();
    if (!address || !password || (registering && (!name.trim() || password.length < 12))) {
      show(registering ? "errors:auth.registerIncomplete" : "errors:auth.signInIncomplete");
      return;
    }
    setBusy(true);
    setMessage(null);
    notice.clear();
    try {
      if (registering) {
        await mobileSession.register({ email: address, password, display_name: name.trim() });
        setRegistering(false);
        setPassword("");
        show("auth:notice.registered", "info");
      } else {
        const profile = await mobileSession.signIn({ email: address, password });
        setPassword("");
        setMessage(null);
        client.setQueryData(meKey, profile);
        router.replace("/explore");
      }
    } catch (error) {
      show(errorKey(error, "auth:error.generic"));
    } finally {
      setBusy(false);
    }
  }

  const shown = notice.key
    ? { key: notice.key, tone: "info" as const }
    : (message ?? (me.isError ? { key: "auth:error.sessionCheck" as const, tone: "error" as const } : null));

  return (
    <Screen centered edges={["top", "left", "right", "bottom"]}>
      <Row style={{ justifyContent: "space-between", alignItems: "center" }}>
        <AppText variant="title">GatherX</AppText>
        <Button variant="link" accessibilityRole="link" label={t("common:systemStatus")} onPress={() => router.push("/status")} />
      </Row>
      <Card>
        <AppText variant="display">{t(registering ? "auth:title.register" : "auth:title.signIn")}</AppText>
        {registering && (
          <TextField label={t("auth:field.displayName")} value={name} onChangeText={setName} maxLength={100} editable={!busy} />
        )}
        <TextField
          label={t("auth:field.email")}
          value={email}
          onChangeText={setEmail}
          editable={!busy}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          maxLength={254}
        />
        <TextField
          label={t("auth:field.password")}
          value={password}
          onChangeText={setPassword}
          editable={!busy}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={registering ? "new-password" : "current-password"}
          maxLength={128}
          hint={registering ? t("auth:passwordNote") : undefined}
        />
        <Button
          variant="primary"
          disabled={busy}
          label={t(busy ? "common:pleaseWait" : registering ? "auth:action.createAccount" : "auth:action.signIn")}
          onPress={() => void submit()}
        />
        <Row style={{ justifyContent: "center", alignItems: "center" }}>
          <AppText variant="muted">{t(registering ? "auth:switch.haveAccount" : "auth:switch.newHere")}</AppText>
          <Button
            variant="link"
            disabled={busy}
            label={t(registering ? "auth:action.signIn" : "auth:action.switchToRegister")}
            onPress={() => {
              setRegistering(!registering);
              setPassword("");
              setMessage(null);
              notice.clear();
            }}
          />
        </Row>
        {shown && <Notice tone={shown.tone} message={t(shown.key)} />}
      </Card>
    </Screen>
  );
}
