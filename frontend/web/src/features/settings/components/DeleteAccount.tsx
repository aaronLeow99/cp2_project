import { matchLocale } from "@gatherx/i18n/metadata";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays } from "lucide-react";
import { useId, useRef } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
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
} from "../../../components/ui/dialog";
import { ListGroup, ListRow } from "../../../components/ui/list-group";
import { cn } from "../../../lib/cn";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { deleteAccountSchema, type DeleteAccountValues } from "../../../lib/schemas";
import { formatTimeRange } from "../../../lib/time";
import { useSession } from "../../auth/api";
import { HostingNotEnded, useDeleteAccount, WRONG_PASSWORD } from "../api";
import { PasswordField } from "./PasswordField";
import { SettingsSection } from "./SettingsSection";

const GOES = ["profile", "choices", "places", "votes", "lists", "hosting"] as const;
const STAYS = ["messages", "activities", "attendance"] as const;

/** One of the two lists: its heading, a line where there is one, and what it holds. */
function Part({ title, line, items }: { title: string; line?: string; items: string[] }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={id} className="text-h3">
        {title}
      </h3>
      {line && <p className="text-body">{line}</p>}
      <ul
        aria-labelledby={id}
        className="flex list-disc flex-col gap-1.5 pl-5 text-body marker:text-text-muted"
      >
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Settings › Account › Delete account (ADR 0028): what is deleted and what stays, then the password,
 * then one more question. There is no way back, so nothing is sent before both.
 */
export function DeleteAccount() {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const email = useSession().data?.email;
  const remove = useDeleteAccount();
  const question = useOverlay();
  const button = useRef<HTMLButtonElement>(null);
  const problem = useRef<HTMLDivElement>(null);
  /** Whether the question closes because the server refused, and not because the person kept it. */
  const refused = useRef(false);
  const {
    register,
    handleSubmit,
    getValues,
    getFieldState,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<DeleteAccountValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { password: "" },
  });

  const ask = handleSubmit(() => question.show());
  const confirm = () =>
    remove.mutate(getValues("password"), {
      onError: (cause) => {
        if (cause instanceof AppError && cause.key === WRONG_PASSWORD)
          setError("password", { message: cause.key });
        refused.current = true;
        question.finish();
      },
    });
  const failed = remove.isError ? errorKey(remove.error, "settings:delete.failed") : null;
  const hosting = remove.error instanceof HostingNotEnded ? remove.error.activities : null;

  return (
    <SettingsSection
      title={t("settings:delete.title")}
      intro={t("settings:delete.intro")}
      focusOnOpen
    >
      <Part
        title={t("settings:delete.goes.title")}
        items={GOES.map((key) => t(`settings:delete.goes.${key}`))}
      />
      <Part
        title={t("settings:delete.stays.title")}
        line={t("settings:delete.stays.name")}
        items={STAYS.map((key) => t(`settings:delete.stays.${key}`))}
      />
      <p className="text-body">{t("settings:delete.after")}</p>
      <form onSubmit={ask} noValidate className="flex max-w-md flex-col gap-4">
        {/* Not shown: it tells a password manager which account the password belongs to. */}
        <input type="text" autoComplete="username" value={email ?? ""} readOnly hidden />
        <PasswordField
          id="delete-password"
          label={t("settings:password.current")}
          error={errors.password?.message}
          autoComplete="current-password"
          field={register("password")}
        />
        <Button
          ref={button}
          type="submit"
          variant="danger"
          className="mt-1 scroll-mb-24 self-start"
        >
          {t("settings:delete.title")}
        </Button>
      </form>
      {failed && failed !== WRONG_PASSWORD && (
        <div
          ref={problem}
          role="alert"
          tabIndex={-1}
          // Clear of the phone's bars when it takes the focus, with the first activities below it.
          className={cn(
            "scroll-mt-20 text-body focus:outline-none",
            hosting ? "scroll-mb-64" : "scroll-mb-24",
          )}
        >
          <p className={hosting ? "font-semibold" : "text-danger"}>{t(failed)}</p>
          {hosting && <p>{t("settings:delete.hosting.body")}</p>}
        </div>
      )}
      {hosting && (
        <ListGroup>
          {hosting.map(({ id, public_slug, title, starts_at, ends_at }) => (
            <ListRow
              key={id}
              asChild
              icon={CalendarDays}
              label={title}
              description={formatTimeRange(starts_at, ends_at, locale)}
              chevron
            >
              <Link to={`/a/${public_slug}/manage`} />
            </ListRow>
          ))}
        </ListGroup>
      )}
      <Dialog open={question.open} onOpenChange={question.onOpenChange}>
        <DialogContent
          closeLabel={t("common:close")}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!refused.current) button.current?.focus();
            else if (getFieldState("password").error) setFocus("password");
            else problem.current?.focus();
            refused.current = false;
          }}
        >
          <OverlayGuard busy={remove.isPending} />
          <DialogHeader>
            <DialogTitle>{t("settings:delete.confirm.title")}</DialogTitle>
            <DialogDescription>{t("settings:delete.confirm.body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={remove.isPending} onClick={question.close}>
              {t("settings:delete.confirm.keep")}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={confirm}>
              {t("settings:delete.confirm.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}
