// Change your password (A1.10, D-39): the current one, then the new one twice. The server signs out every
// other device and keeps this one (INV-30).
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { AppText, Button } from "../../../l1-controls";
import { FormTextField, Notice, Screen } from "../../../l2-compositions";
import { WRONG_PASSWORD } from "../../../l4-features/settings/account-api";
import { passwordChangeSchema } from "../../../l4-features/settings/account-schema";
import { useChangePassword } from "../../../l4-features/settings/use-account";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";

const EMPTY = { current: "", password: "", confirm: "" };

export default function ChangePasswordScreen() {
  const { t } = useAppTranslation();
  const save = useChangePassword();
  const { control, handleSubmit, reset, setError, formState } = useForm({ resolver: zodResolver(passwordChangeSchema), defaultValues: EMPTY });
  const wrong = formState.errors.current?.message === WRONG_PASSWORD;
  const submit = handleSubmit(({ current, password }) =>
    save.mutate(
      { current, password },
      {
        onSuccess: () => reset(EMPTY),
        onError: (cause) => {
          if (cause instanceof AppError && cause.key === WRONG_PASSWORD) setError("current", { message: cause.key }, { shouldFocus: true });
        },
      },
    ),
  );
  const field = { editable: !save.isPending, secureTextEntry: true, autoCapitalize: "none", autoCorrect: false, maxLength: 128, onEdit: save.reset } as const;
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <AppText variant="muted">{t("app:account.passwordIntro")}</AppText>
      <FormTextField {...field} control={control} name="current" label={t("app:account.currentPassword")} autoComplete="current-password" returnKeyType="next" />
      <FormTextField {...field} control={control} name="password" label={t("auth:reset.newPassword")} hint={t("auth:passwordNote")} autoComplete="new-password" returnKeyType="next" />
      <FormTextField {...field} control={control} name="confirm" label={t("auth:reset.confirm")} autoComplete="new-password" returnKeyType="go" onSubmitEditing={() => void submit()} />
      <Notice tone="error" message={save.isError && !wrong ? t(errorKey(save.error, "app:account.passwordFailed")) : ""} />
      <Notice message={save.isSuccess ? t("app:account.passwordSaved") : ""} />
      <Button variant="primary" label={t("app:account.savePassword")} pending={save.isPending} onPress={() => void submit()} />
    </Screen>
  );
}
