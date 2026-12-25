// First sign-in setup (the web's /onboarding): username and 1 to 5 activities (no level: it is given per
// activity; no region: Home and Explore start with all of Malaysia, ADR 0027). Saving sets the username, which ends onboarding; the signed-in
// gate then opens the tabs.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useController, useForm } from "react-hook-form";

import { clearSignedInState } from "../../l4-features/auth/clear-signed-in";
import { mobileSession } from "../../l4-features/auth/session";
import { onboardingApi, useCategories } from "../../l4-features/onboarding/mobile";
import { setupSchema } from "../../l4-features/onboarding/schema";
import { AppError, errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { meKey } from "../../lib/query";
import { MAX_INTERESTS } from "../../lib/schemas";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Loading } from "../../l1-controls";
import { CheckRow, FormTextField, Notice, Screen } from "../../l2-compositions";

export default function OnboardingScreen() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const { space } = useTheme();
  const categories = useCategories();
  const { control, handleSubmit, setError, formState: { errors } } = useForm({
    resolver: zodResolver(setupSchema),
    defaultValues: { username: "", interests: [] },
  });
  const { field: interests } = useController({ control, name: "interests" });
  // Continue is at the end of a long page, and the username is at its top: an error there would not be seen.
  const page = useRef<ScrollView>(null);
  const showTop = () => page.current?.scrollTo({ y: 0 });

  const save = useMutation({
    mutationFn: onboardingApi.save,
    // The profile now has a username, so the signed-in gate opens the tabs.
    onSuccess: (profile) => client.setQueryData(meKey, profile),
    onError: (cause) => {
      if (cause instanceof AppError && cause.key === "errors:onboarding.usernameTaken") {
        setError("username", { message: cause.key });
        showTop();
      }
    },
  });
  const signOut = useMutation({
    mutationFn: () => mobileSession.signOut(),
    onSettled: () => clearSignedInState(client),
  });

  const chosen = interests.value;
  const full = chosen.length >= MAX_INTERESTS;
  const listError = errors.interests?.message ?? errors.interests?.root?.message;
  const usernameTaken = errors.username?.message === "errors:onboarding.usernameTaken";
  const busy = save.isPending || signOut.isPending;

  function toggle(categoryId: string) {
    const without = chosen.filter((interest) => interest.category_id !== categoryId);
    interests.onChange(
      without.length < chosen.length ? without : [...chosen, { category_id: categoryId }],
    );
  }

  const submit = () =>
    handleSubmit(
      (values) => save.mutate(values),
      (found) => {
        if (found.username) showTop();
      },
    )();

  return (
    <Screen edges={["left", "right", "bottom"]} scroller={page}>
      <AppText variant="muted">{t("app:onboarding.intro")}</AppText>

      <FormTextField
        control={control}
        name="username"
        label={t("onboarding:username.label")}
        hint={t("onboarding:username.note")}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        maxLength={64}
      />

      <AppText variant="heading">{t("onboarding:interests.legend")}</AppText>
      <AppText variant="muted">{t("onboarding:interests.note")}</AppText>
      {categories.isPending && <Loading label={t("common:loading")} />}
      {categories.isError && (
        <Notice tone="error" message={t(errorKey(categories.error, "errors:categories.loadFailed"))} />
      )}
      <View style={{ gap: space.sm }}>
      {(categories.data ?? []).map((category) => {
        const name = isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
        // An interest is a category only; the level is given per activity (PR 6).
        const picked = chosen.some((item) => item.category_id === category.id);
        return (
          <View key={category.id} style={{ gap: space.xs }}>
            <CheckRow label={name} checked={picked} disabled={(!picked && full) || busy} onPress={() => toggle(category.id)} />
          </View>
        );
      })}
      </View>
      {listError && <AppText variant="error">{t(listError as TranslationKey)}</AppText>}

      <Button
        variant="primary"
        disabled={busy}
        label={t(save.isPending ? "common:pleaseWait" : "onboarding:action")}
        onPress={() => void submit()}
      />
      {save.isError && !usernameTaken && (
        <Notice tone="error" message={t(errorKey(save.error, "errors:onboarding.saveFailed"))} />
      )}
      <Button variant="link" disabled={busy} label={t("auth:action.signOut")} onPress={() => signOut.mutate()} />
    </Screen>
  );
}
