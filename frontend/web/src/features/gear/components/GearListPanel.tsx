import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { gearLabel, gearListIssue } from "../../../lib/schemas";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { useGear, useGearMutation, type GearItem } from "../api";
import { AddGear } from "./GearInputs";

type ActivityTimes = { id: string; starts_at: string; ends_at: string };

function Modified({
  item,
  account,
  activityId,
}: {
  item: GearItem;
  account: string;
  activityId: string;
}) {
  const { t } = useAppTranslation();
  const badge = useRef<HTMLSpanElement>(null);
  const { mutate } = useGearMutation(account, activityId);
  useEffect(() => {
    if (!badge.current || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry.isIntersecting && document.visibilityState === "visible") {
        timer = setTimeout(() => {
          if (document.visibilityState === "visible")
            mutate({ action: "seen", itemId: item.id, version: item.label_version });
        }, 1600);
      }
    });
    observer.observe(badge.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [item.id, item.label_version, mutate]);
  return (
    <span
      ref={badge}
      className="self-start rounded-full border border-border px-2 py-0.5 text-small"
    >
      {t("activity:gear.modified")}
    </span>
  );
}

export function GearListPanel({
  account,
  activity,
  manage = false,
  offerUntil,
}: {
  account: string;
  activity: ActivityTimes;
  manage?: boolean;
  offerUntil?: string | null;
}) {
  const { t } = useAppTranslation();
  const heading = useId();
  const { data, isError, refetch } = useGear(account, activity.id);
  const mutation = useGearMutation(account, activity.id);
  const [dialog, setDialog] = useState<{ mode: "rename" | "delete"; item: GearItem }>();
  const [label, setLabel] = useState("");
  const [issue, setIssue] = useState<TranslationKey>();
  useEffect(() => {
    const now = Date.now();
    const timers = [activity.starts_at, activity.ends_at, offerUntil]
      .map((time) => Date.parse(time ?? ""))
      .filter((instant) => instant > now && instant - now < 2_147_483_647)
      .map((instant) => setTimeout(() => void refetch(), instant - now));
    return () => timers.forEach(clearTimeout);
  }, [activity.starts_at, activity.ends_at, offerUntil, refetch]);

  if ((!manage && !data?.items.length) || data === null) return null;

  function open(mode: "rename" | "delete", item: GearItem) {
    setDialog({ mode, item });
    setLabel(item.label);
    setIssue(undefined);
    mutation.reset();
  }

  async function confirm() {
    if (!dialog || !data) return;
    try {
      if (dialog.mode === "delete") {
        await mutation.mutateAsync({ action: "delete", itemId: dialog.item.id });
      } else {
        const parsed = gearLabel.safeParse(label);
        if (!parsed.success) {
          setIssue("activity:gear.required");
          return;
        }
        const nameIssue = gearListIssue(
          data.items.map((item) =>
            item.id === dialog.item.id ? { ...item, label: parsed.data } : item,
          ),
        );
        setIssue(nameIssue);
        if (nameIssue) return;
        await mutation.mutateAsync({
          action: "rename",
          itemId: dialog.item.id,
          label: parsed.data,
        });
      }
      setDialog(undefined);
    } catch {
      // Mutation errors are shown inside the dialog.
    }
  }

  const error = mutation.error && t(errorKey(mutation.error, "activity:gear.failure"));
  const personal = data?.items.filter((item) => item.kind === "personal") ?? [];
  const showManage = manage && data?.can_manage;
  return (
    <section
      aria-labelledby={heading}
      className="mx-auto flex w-full max-w-5xl flex-col gap-4 rounded-xl border border-border bg-surface p-5"
    >
      <div className="space-y-1">
        <h2 id={heading} className="text-h2">
          {t("activity:gear.title")}
        </h2>
        {personal.length > 0 && (
          <p className="text-body text-text-muted">
            {t("activity:gear.checked", {
              checked: personal.filter((item) => item.checked).length,
              total: personal.length,
            })}
          </p>
        )}
        {data && !data.can_use && !data.can_manage && (
          <p className="text-body text-text-muted">{t("activity:gear.readOnly")}</p>
        )}
        {data && manage && !data.can_manage && data.can_use && (
          <p className="text-body text-text-muted">{t("activity:gear.locked")}</p>
        )}
      </div>

      {isError ? (
        <p role="alert">{t("activity:gear.failure")}</p>
      ) : !data ? (
        <Waiting onRetry={() => void refetch()}>
          <SkeletonRows />
        </Waiting>
      ) : data.items.length === 0 ? (
        <p className="text-text-muted">{t("activity:gear.empty")}</p>
      ) : (
        <ul aria-label={t("activity:gear.title")} className="divide-y divide-border">
          {data.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-medium wrap-anywhere">{item.label}</span>
                <span className="text-body text-text-muted">
                  {item.claimant_name
                    ? t("activity:gear.claimant", { name: item.claimant_name })
                    : t(`activity:gear.${item.kind}`)}
                </span>
                {item.modified && (
                  <Modified
                    key={item.label_version}
                    item={item}
                    account={account}
                    activityId={activity.id}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.kind === "personal" && (
                  <input
                    type="checkbox"
                    checked={item.checked}
                    aria-label={t(item.checked ? "activity:gear.uncheck" : "activity:gear.check", {
                      label: item.label,
                    })}
                    className="size-5 accent-primary"
                    disabled={!data.can_use || mutation.isPending}
                    onChange={() =>
                      mutation.mutate({
                        action: item.checked ? "uncheck" : "check",
                        itemId: item.id,
                      })
                    }
                  />
                )}
                {item.kind === "shared" &&
                  data.can_use &&
                  (item.claimed_by_me || !item.claimant_name) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={mutation.isPending}
                      onClick={() =>
                        mutation.mutate({
                          action: item.claimed_by_me ? "release" : "claim",
                          itemId: item.id,
                        })
                      }
                    >
                      {t(item.claimed_by_me ? "activity:gear.release" : "activity:gear.claim")}
                    </Button>
                  )}
                {showManage && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => open("rename", item)}
                    >
                      {t("activity:gear.rename")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => open("delete", item)}
                    >
                      {t("activity:gear.remove")}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {showManage && data && (
        <AddGear
          items={data.items}
          disabled={mutation.isPending}
          onAdd={(body) => mutation.mutateAsync({ action: "add", body })}
        />
      )}
      {!dialog && error && (
        <p role="alert" className="text-body text-danger">
          {error}
        </p>
      )}

      <Dialog
        open={Boolean(dialog)}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(undefined);
            mutation.reset();
          }
        }}
      >
        {dialog && (
          <DialogContent closeLabel={t("common:close")}>
            <DialogHeader>
              <DialogTitle>
                {dialog.mode === "delete"
                  ? t("activity:gear.deleteTitle", { label: dialog.item.label })
                  : t("activity:gear.rename")}
              </DialogTitle>
              <DialogDescription>
                {dialog.mode === "rename"
                  ? dialog.item.label
                  : dialog.item.claimant_name
                    ? t("activity:gear.deleteClaimed", { name: dialog.item.claimant_name })
                    : t("activity:gear.deleteFree")}
              </DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void confirm();
              }}
            >
              {dialog.mode === "rename" && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={heading + "-rename"}>{t("activity:gear.name")}</Label>
                  <Input
                    id={heading + "-rename"}
                    value={label}
                    onChange={(event) => {
                      setLabel(event.target.value);
                      setIssue(undefined);
                    }}
                  />
                </div>
              )}
              {(issue || error) && (
                <p role="alert" className="text-body text-danger">
                  {issue ? t(issue) : error}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDialog(undefined);
                    mutation.reset();
                  }}
                >
                  {t("activity:gear.cancel")}
                </Button>
                <Button
                  type="submit"
                  variant={dialog.mode === "delete" ? "danger" : "primary"}
                  disabled={mutation.isPending}
                >
                  {t(dialog.mode === "delete" ? "activity:gear.remove" : "activity:gear.save")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
