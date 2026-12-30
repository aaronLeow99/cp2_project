// "Start a poll", after the web's PollDialog: a question, 2 to 6 options and a deadline preset. The
// poll is single choice and anonymous, so there is nothing else to set. Give it a new `key` for each
// opening, so a cancelled poll never comes back.
import { zodResolver } from "@hookform/resolvers/zod";
import Plus from "lucide-react-native/icons/plus";
import X from "lucide-react-native/icons/x";
import { createElement, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, IconButton } from "../../l1-controls";
import { Chip, FormTextField, Notice, Sheet } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { POLL_LIMITS, pollForm, pollPayload, type PollDeadline, type PollFormInput } from "../../lib/schemas";
import { newId } from "../../lib/uuid";
import type { PollRequest } from "./models";
import { pollClosesAt, pollDeadlines } from "./timeline";

const DEADLINE_LABEL = {
  none: "chat:poll.deadlineNone",
  hour: "chat:poll.deadlineHour",
  day: "chat:poll.deadlineDay",
  start: "chat:poll.deadlineStart",
} as const satisfies Record<PollDeadline, TranslationKey>;

type Attempt = { signature: string; id: string; closesAt: string | null };
type Props = { visible: boolean; startsAt: string; onClose: () => void; onCreate: (request: PollRequest) => Promise<void> };

export function PollSheet({ visible, startsAt, onClose, onCreate }: Props) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const [presets] = useState(() => pollDeadlines(startsAt, new Date()));
  const [failure, setFailure] = useState("");
  // A retry after a failure sends the same id and deadline, so a poll the server already made is
  // returned instead of made twice; changing anything starts a new request.
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const { control, handleSubmit, formState } = useForm<PollFormInput>({
    resolver: zodResolver(pollForm),
    defaultValues: { question: "", options: [{ label: "" }, { label: "" }], deadline: "none" },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "options" });
  const optionsError = formState.errors.options?.root?.message ?? formState.errors.options?.message;

  const submit = handleSubmit(async (form) => {
    setFailure("");
    const { question, options } = pollPayload(form);
    const signature = JSON.stringify([question, options, form.deadline]);
    const current =
      attempt?.signature === signature ? attempt : { signature, id: newId(), closesAt: pollClosesAt(form.deadline, new Date(), startsAt) };
    setAttempt(current);
    try {
      await onCreate({ client_message_id: current.id, question, options, closes_at: current.closesAt });
      onClose();
    } catch (cause) {
      setFailure(t(errorKey(cause, "errors:chat.pollFailed")));
    }
  });

  return (
    <Sheet
      visible={visible}
      title={t("chat:poll.title")}
      onClose={onClose}
      closeLabel={t("chat:poll.cancel")}
      footer={<Button variant="primary" label={t("chat:poll.submit")} pending={formState.isSubmitting} onPress={() => void submit()} />}
    >
      <AppText variant="muted">{t("chat:poll.description")}</AppText>
      <FormTextField control={control} name="question" label={t("chat:poll.question")} placeholder={t("chat:poll.questionPlaceholder")} />
      {fields.map((field, index) => (
        <View key={field.id} style={{ flexDirection: "row", alignItems: "flex-start", gap: space.xs }}>
          <FormTextField control={control} name={`options.${index}.label`} label={t("chat:poll.option", { number: index + 1 })} />
          <View style={{ paddingTop: 24 }}>
            <IconButton
              accessibilityLabel={t("chat:poll.removeOption", { number: index + 1 })}
              disabled={fields.length <= POLL_LIMITS.optionsMin}
              onPress={() => remove(index)}
            >
              {createElement(X, { size: 20, strokeWidth: 1.75, color: colors.text })}
            </IconButton>
          </View>
        </View>
      ))}
      {optionsError !== undefined && <AppText variant="error">{t(optionsError as TranslationKey)}</AppText>}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <IconButton accessibilityLabel={t("chat:poll.addOption")} disabled={fields.length >= POLL_LIMITS.optionsMax} onPress={() => append({ label: "" })}>
          {createElement(Plus, { size: 20, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
        <AppText variant="label" accessible={false} importantForAccessibility="no">{t("chat:poll.addOption")}</AppText>
      </View>
      <AppText variant="label">{t("chat:poll.deadline")}</AppText>
      <Controller
        control={control}
        name="deadline"
        render={({ field }) => (
          <View accessibilityRole="radiogroup" accessibilityLabel={t("chat:poll.deadline")} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {presets.map((preset) => (
              <Chip key={preset} label={t(DEADLINE_LABEL[preset])} selected={field.value === preset} onPress={() => field.onChange(preset)} />
            ))}
          </View>
        )}
      />
      <Notice tone="error" message={failure} />
    </Sheet>
  );
}
