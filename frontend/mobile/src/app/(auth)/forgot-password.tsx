// Asks for a password-reset mail (the web's /forgot-password). The answer is the same for every
// address. The emailed link opens the web page in the browser.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useForm } from "react-hook-form";

import { authApi } from "../../l4-features/auth/mobile";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { emailOnlySchema, type EmailOnlyValues } from "../../lib/schemas";
import { AppText, Button, Card } from "../../l1-controls";
import { FormTextField, Notice, Screen } from "../../l2-compositions";

export default function ForgotPasswordRoute() {
  const { t } = useAppTranslation();
  const request = useMutation({ mutationFn: authApi.forgotPassword });
  const { control, handleSubmit } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: "" },
  });
  const submit = handleSubmit(({ email }) => request.mutate(email));

  return (
    <Screen edges={["left", "right", "bottom"]}>
      <Card>
        <AppText variant="muted">{t("auth:recovery.intro")}</AppText>
        <FormTextField
          control={control}
          name="email"
          label={t("auth:field.email")}
          editable={!request.isPending}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          maxLength={254}
          returnKeyType="send"
          onSubmitEditing={() => void submit()}
        />
        <Button
          variant="primary"
          disabled={request.isPending}
          label={t(request.isPending ? "common:pleaseWait" : "auth:recovery.action")}
          onPress={() => void submit()}
        />
        {request.isError && <Notice tone="error" message={t(errorKey(request.error, "errors:auth.requestFailed"))} />}
        {request.isSuccess && <Notice message={t("auth:recovery.sent")} />}
      </Card>
      <Button variant="link" label={t("auth:link.backToSignIn")} onPress={() => router.back()} />
    </Screen>
  );
}
