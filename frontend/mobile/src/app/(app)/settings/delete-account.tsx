// Delete account (A1.15, ADR 0028), after the web's: what is deleted and what stays, then the password, then one
// more question. There is no way back, so nothing is sent before both.
import { zodResolver } from "@hookform/resolvers/zod";
import { formatTimeRange } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Keyboard, type ScrollView, View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Button } from "../../../l1-controls";
import { ConfirmSheet, FormTextField, LinkRow, Notice, Screen } from "../../../l2-compositions";
import { DELETE_WRONG_PASSWORD, HostingNotEnded } from "../../../l4-features/settings/account-api";
import { useDeleteAccount } from "../../../l4-features/settings/use-account";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../lib/i18n";
import { deleteAccountSchema } from "../../../lib/schemas";

/** The question goes away first: under it the field cannot take the focus. */
const FOCUS_MS = 500;
/** The page is told of a new height a little before it can scroll that far. */
const RESIZE_MS = 100;

const GOES = ["profile", "choices", "places", "votes", "lists", "hosting"] as const;
const STAYS = ["messages", "activities", "attendance"] as const;

/** One of the two lists: its heading, a line where there is one, and what it holds. */
function Part({ title, line, items }: { title: string; line?: string; items: string[] }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="card" accessibilityRole="header">{title}</AppText>
      {line !== undefined && <AppText>{line}</AppText>}
      {items.map((item) => (
        <View key={item} style={{ flexDirection: "row", gap: space.sm }}>
          <AppText variant="muted" style={{ lineHeight: 24 }} importantForAccessibility="no">{"\u2022"}</AppText>
          <AppText style={{ flex: 1 }}>{item}</AppText>
        </View>
      ))}
    </View>
  );
}

export default function DeleteAccountScreen() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const headerHeight = useHeaderHeight();
  const remove = useDeleteAccount();
  const [asking, setAsking] = useState(false);
  const { control, getValues, handleSubmit, setError, setFocus, formState } = useForm({ resolver: zodResolver(deleteAccountSchema), defaultValues: { password: "" } });
  // The field is far down on a long page: the keyboard would cover it, and what a refusal says comes below it.
  const page = useRef<ScrollView>(null);
  const fieldTop = useRef(0);
  const showField = () => void setTimeout(() => page.current?.scrollTo({ y: fieldTop.current }), RESIZE_MS);
  const ask = handleSubmit(() => setAsking(true));
  const confirm = () =>
    remove.mutate(getValues("password"), {
      onError: (cause) => {
        setAsking(false);
        showField();
        if (cause instanceof AppError && cause.key === DELETE_WRONG_PASSWORD) setError("password", { message: cause.key });
      },
    });
  const hosting = remove.error instanceof HostingNotEnded ? remove.error.activities : [];
  const wrong = formState.errors.password?.message === DELETE_WRONG_PASSWORD;
  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setFocus("password"), FOCUS_MS);
    return () => clearTimeout(timer);
  }, [wrong, setFocus]);
  const failed = remove.isError && !wrong && hosting.length === 0 ? t(errorKey(remove.error, "settings:delete.failed")) : "";
  return (
    <Screen edges={["left", "right", "bottom"]} scroller={page} headerHeight={headerHeight} onResize={() => Keyboard.isVisible() && showField()}>
      <AppText variant="muted">{t("settings:delete.intro")}</AppText>
      <Part title={t("settings:delete.goes.title")} items={GOES.map((key) => t(`settings:delete.goes.${key}`))} />
      <Part title={t("settings:delete.stays.title")} line={t("settings:delete.stays.name")} items={STAYS.map((key) => t(`settings:delete.stays.${key}`))} />
      <AppText>{t("settings:delete.after")}</AppText>
      <View onLayout={({ nativeEvent }) => { fieldTop.current = nativeEvent.layout.y; }}>
        <FormTextField
          control={control}
          name="password"
          label={t("settings:password.current")}
          editable={!remove.isPending}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          maxLength={128}
          returnKeyType="done"
          onEdit={remove.reset}
          onSubmitEditing={() => void ask()}
        />
      </View>
      <Notice tone="error" message={failed} />
      {hosting.length > 0 && <Notice message={`${t("settings:delete.hosting.title")}\n${t("settings:delete.hosting.body")}`} />}
      {hosting.map(({ id, title, starts_at, ends_at }) => (
        <LinkRow key={id} icon={CalendarDays} title={title} hint={formatTimeRange(starts_at, ends_at, locale)} onPress={() => router.push({ pathname: "/manage/[id]", params: { id } })} />
      ))}
      <Button variant="danger" label={t("settings:delete.title")} onPress={() => void ask()} />
      <ConfirmSheet
        visible={asking}
        title={t("settings:delete.confirm.title")}
        body={t("settings:delete.confirm.body")}
        action={t("settings:delete.confirm.delete")}
        stay={t("settings:delete.confirm.keep")}
        pending={remove.isPending}
        onStay={() => setAsking(false)}
        onConfirm={confirm}
      />
    </Screen>
  );
}
