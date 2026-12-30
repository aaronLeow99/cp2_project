import { zodResolver } from "@hookform/resolvers/zod";
import {
  POLL_LIMITS,
  pollForm,
  pollPayload,
  type PollDeadline,
  type PollFormInput,
} from "../../../lib/schemas";
import { ChartNoAxesColumn, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useOverlay } from "../../../lib/overlay-history";
import { OverlayGuard } from "../../../components/common/OverlayGuard";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../../components/ui/dialog";
import { FieldError } from "../../../components/ui/field-error";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import type { createChatPoll } from "../api";
import { pollClosesAt, pollDeadlines } from "../timeline";

type PollRequest = Parameters<typeof createChatPoll>[3];

const DEADLINE_LABEL = {
  none: "chat:poll.deadlineNone",
  hour: "chat:poll.deadlineHour",
  day: "chat:poll.deadlineDay",
  start: "chat:poll.deadlineStart",
} as const satisfies Record<PollDeadline, string>;

/**
 * "Start a poll" (T-W4.05): the button beside the message box and the dialog it opens. A question,
 * 2 to 6 options and a deadline preset; the poll is single choice and anonymous, so there is
 * nothing else to set. The form is rebuilt on each open, so a cancelled poll never comes back.
 */
export function PollDialog({
  startsAt,
  onCreate,
}: {
  /** When the activity starts: "before the activity starts" is offered only while it is ahead. */
  startsAt: string;
  onCreate: (request: PollRequest) => Promise<void>;
}) {
  const { t } = useAppTranslation();
  const dialog = useOverlay();
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("chat:room.startPoll")}>
          <ChartNoAxesColumn aria-hidden="true" className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t("common:close")}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <PollForm
          startsAt={startsAt}
          onCreate={onCreate}
          onCancel={dialog.close}
          onDone={dialog.finish}
        />
      </DialogContent>
    </Dialog>
  );
}

function PollForm({
  startsAt,
  onCreate,
  onCancel,
  onDone,
}: {
  startsAt: string;
  onCreate: (request: PollRequest) => Promise<void>;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useAppTranslation();
  const ids = { question: useId(), options: useId() };
  const [presets] = useState(() => pollDeadlines(startsAt, new Date()));
  const [failure, setFailure] = useState<string | null>(null);
  // A retry after a failure sends the same id and deadline, so a poll the server already made is
  // returned instead of made twice; changing anything starts a new request.
  const [attempt, setAttempt] = useState<{
    signature: string;
    id: string;
    closesAt: string | null;
  } | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<PollFormInput>({
    resolver: zodResolver(pollForm),
    defaultValues: { question: "", options: [{ label: "" }, { label: "" }], deadline: "none" },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "options" });
  const optionsError = errors.options?.root?.message ?? errors.options?.message;

  const submit = handleSubmit(async (form) => {
    setFailure(null);
    const { question, options } = pollPayload(form);
    const signature = JSON.stringify([question, options, form.deadline]);
    let current = attempt;
    if (current?.signature !== signature) {
      current = {
        signature,
        id: crypto.randomUUID(),
        closesAt: pollClosesAt(form.deadline, new Date(), startsAt),
      };
      setAttempt(current);
    }
    try {
      await onCreate({
        client_message_id: current.id,
        question,
        options,
        closes_at: current.closesAt,
      });
      onDone();
    } catch (cause) {
      setFailure(t(errorKey(cause, "errors:chat.pollFailed")));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <OverlayGuard dirty={isDirty} />
      <DialogHeader>
        <DialogTitle>{t("chat:poll.title")}</DialogTitle>
        <DialogDescription>{t("chat:poll.description")}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor={ids.question}>{t("chat:poll.question")}</Label>
        <Input
          id={ids.question}
          autoComplete="off"
          placeholder={t("chat:poll.questionPlaceholder")}
          aria-invalid={errors.question ? true : undefined}
          aria-describedby={errors.question ? `${ids.question}-error` : undefined}
          {...register("question")}
        />
        <FieldError id={`${ids.question}-error`} message={errors.question?.message} />
      </div>

      <fieldset className="grid gap-2" aria-describedby={optionsError ? ids.options : undefined}>
        <legend className="mb-2 text-label text-text">{t("chat:poll.options")}</legend>
        {fields.map((field, index) => {
          const error = errors.options?.[index]?.label?.message;
          return (
            <div key={field.id} className="grid gap-1">
              <div className="flex items-center gap-2">
                <Input
                  autoComplete="off"
                  aria-label={t("chat:poll.option", { number: index + 1 })}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${ids.options}-${index}` : undefined}
                  {...register(`options.${index}.label`)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("chat:poll.removeOption", { number: index + 1 })}
                  disabled={fields.length <= POLL_LIMITS.optionsMin}
                  onClick={() => remove(index)}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              <FieldError id={`${ids.options}-${index}`} message={error} />
            </div>
          );
        })}
        <FieldError id={ids.options} message={optionsError} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={fields.length >= POLL_LIMITS.optionsMax}
          onClick={() => append({ label: "" })}
        >
          <Plus aria-hidden="true" />
          {t("chat:poll.addOption")}
        </Button>
      </fieldset>

      <fieldset className="grid gap-1">
        <legend className="mb-2 text-label text-text">{t("chat:poll.deadline")}</legend>
        {presets.map((preset) => (
          <label key={preset} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="radio"
              value={preset}
              className="size-5 accent-primary"
              {...register("deadline")}
            />
            {t(DEADLINE_LABEL[preset])}
          </label>
        ))}
      </fieldset>

      {failure && (
        <p role="alert" className="text-body text-danger">
          {failure}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("chat:poll.cancel")}
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {t("chat:poll.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}
