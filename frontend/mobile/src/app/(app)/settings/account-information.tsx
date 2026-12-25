// Account information (A1.10, D-39): the email, which cannot change, and the username, which can change
// once every 30 days. The old name leads to the profile for 90 days; the server does that.
import { zodResolver } from "@hookform/resolvers/zod";
import { formatDateTime } from "@gatherx/i18n/time";
import { useForm, useWatch } from "react-hook-form";

import { AppText, Button, Card } from "../../../l1-controls";
import { FormTextField, Notice, Screen } from "../../../l2-compositions";
import { useMe } from "../../../l4-features/auth/use-me";
import { USERNAME_TAKEN } from "../../../l4-features/settings/account-api";
import { nextUsernameChange, sameUsername, usernameSchema } from "../../../l4-features/settings/account-schema";
import { useChangeUsername } from "../../../l4-features/settings/use-account";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../lib/i18n";
import { useNow } from "../../../lib/use-now";

/** Something that cannot change now, and why. */
function Fixed({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <Card>
      <AppText variant="label">{label}</AppText>
      <AppText selectable>{value}</AppText>
      <AppText variant="muted">{note}</AppText>
    </Card>
  );
}

export default function AccountInformationScreen() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const me = useMe().data;
  const save = useChangeUsername();
  const next = nextUsernameChange(me?.username_changeable_at, useNow());
  const { control, handleSubmit, reset, setError, formState } = useForm({
    resolver: zodResolver(usernameSchema),
    defaultValues: { username: me?.username ?? "" },
  });
  const same = sameUsername(useWatch({ control, name: "username" }), me?.username);
  const taken = formState.errors.username?.message === USERNAME_TAKEN;
  const submit = handleSubmit(({ username }) =>
    save.mutate(username, {
      onSuccess: (saved) => reset({ username: saved.username ?? "" }),
      onError: (cause) => {
        if (cause instanceof AppError && cause.key === USERNAME_TAKEN) setError("username", { message: cause.key });
      },
    }),
  );
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <Fixed label={t("settings:account.email")} value={me?.email ?? ""} note={t("app:account.emailNote")} />
      {next ? (
        <Fixed label={t("settings:account.username")} value={me?.username ?? ""} note={t("app:account.usernameNext", { date: formatDateTime(next, locale) })} />
      ) : (
        <FormTextField
          control={control}
          name="username"
          label={t("settings:account.username")}
          hint={t("app:account.usernameNote")}
          editable={!save.isPending}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          maxLength={64}
          returnKeyType="done"
          onEdit={save.reset}
        />
      )}
      <Notice tone="error" message={save.isError && !taken ? t(errorKey(save.error, "app:account.usernameFailed")) : ""} />
      <Notice message={save.isSuccess ? t("app:account.usernameSaved") : ""} />
      {next === null && (
        <Button variant="primary" label={t("app:account.saveUsername")} disabled={same} pending={save.isPending} onPress={() => void submit()} />
      )}
    </Screen>
  );
}
