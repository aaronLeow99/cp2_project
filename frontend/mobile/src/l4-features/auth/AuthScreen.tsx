// Sign in and register on one screen, as the web's AuthPage: one title, two forms, and switching
// carries the typed email over. `/login` opens the sign-in form and `/signup` the register form.
import { zodResolver } from "@hookform/resolvers/zod";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import type { Text } from "react-native";

import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { useNotice } from "../../lib/notice-store";
import { meKey } from "../../lib/query";
import { registerSchema, signInBody, signInSchema, type RegisterValues, type SignInValues } from "../../lib/schemas";
import { AppText, Button, Card, Row } from "../../l1-controls";
import { FormTextField, moveReaderTo, Notice, Screen } from "../../l2-compositions";
import { mobileSession } from "./session";
import { useMe } from "./use-me";

type Mode = "login" | "register";

type FormProps = {
  /** Text carried over from the other form. */
  carried: string;
  onError: (key: TranslationKey | null) => void;
  onSwitch: (carried: string) => void;
};

function SignInForm({ carried, onError, onSwitch }: FormProps) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const { control, handleSubmit, getValues, formState: { isSubmitting } } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { identifier: carried, password: "" },
  });

  const submit = handleSubmit(async (values) => {
    onError(null);
    try {
      // The signed-in gate takes over once the profile is cached.
      client.setQueryData(meKey, await mobileSession.signIn(signInBody(values)));
    } catch (cause) {
      onError(errorKey(cause, "auth:error.generic"));
    }
  });

  return (
    <>
      <FormTextField
        control={control}
        name="identifier"
        label={t("auth:field.identifier")}
        editable={!isSubmitting}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        keyboardType="email-address"
        maxLength={254}
        returnKeyType="next"
      />
      <FormTextField
        control={control}
        name="password"
        label={t("auth:field.password")}
        editable={!isSubmitting}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        maxLength={128}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Row style={{ justifyContent: "flex-end" }}>
        <Button
          variant="link"
          accessibilityRole="link"
          disabled={isSubmitting}
          label={t("auth:link.forgotPassword")}
          onPress={() => router.push("/forgot-password")}
        />
      </Row>
      <Button
        variant="primary"
        disabled={isSubmitting}
        label={t(isSubmitting ? "common:pleaseWait" : "auth:action.signIn")}
        onPress={() => void submit()}
      />
      <Row style={{ justifyContent: "center", alignItems: "center" }}>
        <AppText variant="muted">{t("auth:switch.newHere")}</AppText>
        <Button
          variant="link"
          disabled={isSubmitting}
          label={t("auth:action.switchToRegister")}
          onPress={() => onSwitch(getValues("identifier"))}
        />
      </Row>
    </>
  );
}

function RegisterForm({ carried, onError, onSwitch, onRegistered }: FormProps & { onRegistered: (email: string) => void }) {
  const { t, i18n } = useAppTranslation();
  const { control, handleSubmit, getValues, formState: { isSubmitting } } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    // Only an email address carries over; a username typed on the sign-in form does not.
    defaultValues: { display_name: "", email: carried.includes("@") ? carried : "", password: "" },
  });

  const submit = handleSubmit(async (values) => {
    onError(null);
    try {
      await mobileSession.register({ ...values, locale: matchLocale([i18n.language]) });
      onRegistered(values.email);
    } catch (cause) {
      onError(errorKey(cause, "auth:error.generic"));
    }
  });

  return (
    <>
      <FormTextField
        control={control}
        name="display_name"
        label={t("auth:field.displayName")}
        editable={!isSubmitting}
        autoComplete="name"
        maxLength={100}
        returnKeyType="next"
      />
      <FormTextField
        control={control}
        name="email"
        label={t("auth:field.email")}
        editable={!isSubmitting}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        maxLength={254}
        returnKeyType="next"
      />
      <FormTextField
        control={control}
        name="password"
        label={t("auth:field.password")}
        hint={t("auth:passwordNote")}
        editable={!isSubmitting}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        maxLength={128}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Button
        variant="primary"
        disabled={isSubmitting}
        label={t(isSubmitting ? "common:pleaseWait" : "auth:action.createAccount")}
        onPress={() => void submit()}
      />
      <Row style={{ justifyContent: "center", alignItems: "center" }}>
        <AppText variant="muted">{t("auth:switch.haveAccount")}</AppText>
        <Button
          variant="link"
          disabled={isSubmitting}
          label={t("auth:action.signIn")}
          onPress={() => onSwitch(getValues("email"))}
        />
      </Row>
    </>
  );
}

export function AuthScreen({ initialMode }: { initialMode: Mode }) {
  const { t } = useAppTranslation();
  const me = useMe();
  const leftover = useNotice();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [carried, setCarried] = useState("");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  // A failed session check still lets the user sign in.
  const shownError = error ?? (me.isError ? "auth:error.sessionCheck" : null);
  const shownNotice = notice ?? leftover.key;
  // The screen that left the message is gone, and with it the place of a screen reader.
  const message = useRef<Text>(null);
  useEffect(() => (leftover.key ? moveReaderTo(message) : undefined), [leftover.key]);

  function show(next: Mode, text: string, message: TranslationKey | null = null) {
    leftover.clear();
    setCarried(text);
    setMode(next);
    setError(null);
    setNotice(message);
  }

  const props = {
    carried,
    onError: (key: TranslationKey | null) => {
      leftover.clear();
      setError(key);
      setNotice(null);
    },
  };

  return (
    <Screen centered edges={["top", "left", "right", "bottom"]}>
      <Row style={{ justifyContent: "space-between", alignItems: "center" }}>
        <AppText variant="title">GatherX</AppText>
        <Button variant="link" accessibilityRole="link" label={t("common:systemStatus")} onPress={() => router.push("/status")} />
      </Row>
      <Card>
        <AppText variant="display">{t(mode === "register" ? "auth:title.register" : "auth:title.signIn")}</AppText>
        {mode === "register" ? (
          <RegisterForm
            key="register"
            {...props}
            onSwitch={(text) => show("login", text)}
            onRegistered={(email) => show("login", email, "auth:notice.registered")}
          />
        ) : (
          <SignInForm key="login" {...props} onSwitch={(text) => show("register", text)} />
        )}
        {shownError && <Notice tone="error" message={t(shownError)} />}
        {shownNotice && <Notice tone="info" message={t(shownNotice)} text={message} />}
      </Card>
    </Screen>
  );
}
