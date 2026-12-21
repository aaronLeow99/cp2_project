// First sign-in setup (the web's /onboarding): username, home area (state, then area) and 1 to 5
// activities with a level in each. Saving sets the username, which ends onboarding; the signed-in
// gate then opens the tabs.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { View } from "react-native";
import { Controller, useController, useForm, useWatch } from "react-hook-form";

import { mobileSession } from "../../l4-features/auth/session";
import { onboardingApi, useCategories, useRegions } from "../../l4-features/onboarding/mobile";
import { AppError, errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { clearSignedInState, meKey } from "../../lib/query";
import { MAX_INTERESTS, onboardingSchema, type OnboardingValues } from "../../lib/schemas";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Loading, Row } from "../../l1-controls";
import { CheckRow, Chip, FormTextField, Notice, Screen, Select } from "../../l2-compositions";

const LEVELS = [1, 2, 3, 4, 5] as const;
/** 0 = no level chosen yet; the schema asks for 1 to 5 (nothing preselected). */
const NO_LEVEL = 0;

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

export default function OnboardingScreen() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const { space } = useTheme();
  const regions = useRegions();
  const categories = useCategories();
  const { control, handleSubmit, setValue, setError, formState: { errors } } = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: { username: "", state_id: "", home_area_id: "", interests: [] },
  });
  const { field: interests } = useController({ control, name: "interests" });
  const stateId = useWatch({ control, name: "state_id" });

  const save = useMutation({
    mutationFn: onboardingApi.save,
    // The profile now has a username, so the signed-in gate opens the tabs.
    onSuccess: (profile) => client.setQueryData(meKey, profile),
    onError: (cause) => {
      if (cause instanceof AppError && cause.key === "errors:onboarding.usernameTaken") {
        setError("username", { message: cause.key });
      }
    },
  });
  const signOut = useMutation({
    mutationFn: () => mobileSession.signOut(),
    onSettled: () => clearSignedInState(client),
  });

  const states = (regions.data ?? []).filter((region) => region.level === "state").sort(byOrder);
  const areas = (regions.data ?? [])
    .filter((region) => region.level === "area" && region.parent_id === stateId)
    .sort(byOrder);
  const chosen = interests.value;
  const full = chosen.length >= MAX_INTERESTS;
  const listError = errors.interests?.message ?? errors.interests?.root?.message;
  const usernameTaken = errors.username?.message === "errors:onboarding.usernameTaken";
  const busy = save.isPending || signOut.isPending;

  function toggle(categoryId: string) {
    const without = chosen.filter((interest) => interest.category_id !== categoryId);
    interests.onChange(
      without.length < chosen.length ? without : [...chosen, { category_id: categoryId, self_skill: NO_LEVEL }],
    );
  }

  function setLevel(categoryId: string, level: number) {
    interests.onChange(
      chosen.map((interest) => (interest.category_id === categoryId ? { ...interest, self_skill: level } : interest)),
    );
  }

  const submit = handleSubmit(({ username, home_area_id, interests: picked }) =>
    save.mutate({ username, home_area_id, interests: picked }),
  );

  return (
    <Screen edges={["left", "right", "bottom"]}>
      <AppText variant="muted">{t("onboarding:intro")}</AppText>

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
      {usernameTaken && <AppText variant="error">{t("errors:onboarding.usernameTaken")}</AppText>}

      <AppText variant="heading">{t("onboarding:area.legend")}</AppText>
      {regions.isError ? (
        <Notice tone="error" message={t(errorKey(regions.error, "errors:onboarding.regionsFailed"))} />
      ) : (
        <Row style={{ flexWrap: "nowrap" }}>
          <Controller
            control={control}
            name="state_id"
            render={({ field }) => (
              <Select
                label={t("onboarding:area.state")}
                value={field.value}
                placeholder={t("onboarding:area.choose")}
                closeLabel={t("common:close")}
                disabled={regions.isPending || busy}
                options={states.map((state) => ({ value: state.id, label: state.name }))}
                error={errors.state_id?.message ? t(errors.state_id.message as TranslationKey) : undefined}
                onChange={(value) => {
                  field.onChange(value);
                  if (value !== field.value) setValue("home_area_id", "");
                }}
              />
            )}
          />
          <Controller
            control={control}
            name="home_area_id"
            render={({ field }) => (
              <Select
                label={t("onboarding:area.area")}
                value={field.value}
                placeholder={t("onboarding:area.choose")}
                closeLabel={t("common:close")}
                disabled={!stateId || busy}
                options={areas.map((area) => ({ value: area.id, label: area.name }))}
                error={errors.home_area_id?.message ? t(errors.home_area_id.message as TranslationKey) : undefined}
                onChange={field.onChange}
              />
            )}
          />
        </Row>
      )}

      <AppText variant="heading">{t("onboarding:interests.legend")}</AppText>
      <AppText variant="muted">{t("onboarding:interests.note")}</AppText>
      {categories.isPending && <Loading label={t("common:loading")} />}
      {categories.isError && (
        <Notice tone="error" message={t(errorKey(categories.error, "errors:categories.loadFailed"))} />
      )}
      <View style={{ gap: space.sm }}>
      {(categories.data ?? []).map((category) => {
        const name = isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
        const position = chosen.findIndex((item) => item.category_id === category.id);
        const picked = position >= 0;
        const level = picked ? chosen[position].self_skill : NO_LEVEL;
        const levelError = picked ? errors.interests?.[position]?.self_skill?.message : undefined;
        return (
          <View key={category.id} style={{ gap: space.xs }}>
            <CheckRow label={name} checked={picked} disabled={(!picked && full) || busy} onPress={() => toggle(category.id)} />
            {picked && (
              <Row accessibilityRole="radiogroup" accessibilityLabel={t("onboarding:interests.level", { name })} style={{ marginLeft: 36 }}>
                {LEVELS.map((value) => (
                  <Chip
                    key={value}
                    label={t(`onboarding:interests.levels.${value}`)}
                    selected={level === value}
                    onPress={() => setLevel(category.id, value)}
                  />
                ))}
              </Row>
            )}
            {levelError && <AppText variant="error">{t(levelError as TranslationKey)}</AppText>}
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
