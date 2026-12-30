import { matchLocale } from "@gatherx/i18n/metadata";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { SkeletonRows, Waiting } from "../../components/common/Waiting";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { formatDateTime, fromLocalInput, toLocalInput } from "../../lib/time";
import type { Activity } from "../activities/api";
import { isCurrentAccount } from "../auth/session-cache";
import { activitySharePath } from "../share/links";
import { createInvite, inviteListKey, revokeInvite, useInviteList } from "./api";

export function InviteManager({
  activity,
  account,
  beforeStart,
}: {
  activity: Activity;
  account: string;
  beforeStart: boolean;
}) {
  const { t, i18n } = useAppTranslation();
  const query = useQueryClient();
  const invitations = useInviteList(account, activity.id);
  const [limit, setLimit] = useState("");
  const [expiry, setExpiry] = useState("");
  const [link, setLink] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [copied, setCopied] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const latest = new Date(Math.min(Date.parse(activity.starts_at), openedAt + 7 * 86_400_000));
  const refresh = () => query.invalidateQueries({ queryKey: inviteListKey(account, activity.id) });
  const checkSession = () => isCurrentAccount(query, account);
  const create = useMutation({
    mutationFn: async () => {
      const invite = await createInvite(
        activity.id,
        {
          max_uses: limit ? Number(limit) : undefined,
          expires_at: expiry ? fromLocalInput(expiry) : undefined,
        },
        checkSession,
      );
      if (!checkSession()) return;
      setLink(
        window.location.origin +
          activitySharePath(activity.public_slug) +
          "#invite=" +
          invite.token,
      );
      setCreatedId(invite.id);
      setCopied(false);
    },
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeInvite(activity.id, id, checkSession),
    onSuccess: (_, id) => {
      if (id === createdId) setLink("");
      return refresh();
    },
  });
  const rows = invitations.data?.pages.flatMap(({ items }) => items) ?? [];
  const canCreate =
    activity.visibility === "invite_only" && activity.status === "published" && beforeStart;

  return (
    <section className="flex flex-col gap-4">
      {link && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
          <Label htmlFor="new-invite-link">{t("activity:invites.linkOnce")}</Label>
          <Input
            id="new-invite-link"
            value={link}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(link)
                .then(() => setCopied(true))
                .catch(() => {
                  document.getElementById("new-invite-link")?.focus();
                });
            }}
          >
            {t(copied ? "activity:invites.copied" : "activity:invites.copy")}
          </Button>
        </div>
      )}
      {canCreate && (
        <form
          className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="invite-expires">{t("activity:invites.expiresOptional")}</Label>
              <Input
                id="invite-expires"
                type="datetime-local"
                value={expiry}
                min={toLocalInput(new Date(openedAt))}
                max={toLocalInput(latest)}
                onChange={(event) => setExpiry(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="invite-limit">{t("activity:invites.limitOptional")}</Label>
              <Input
                id="invite-limit"
                type="number"
                min={1}
                max={2147483647}
                value={limit}
                onChange={(event) => setLimit(event.target.value)}
              />
            </div>
          </div>
          <p className="text-body text-text-muted">
            {t("activity:invites.expiryHint", {
              date: formatDateTime(latest, matchLocale(i18n.languages)),
            })}
          </p>
          <Button type="submit" className="self-start" disabled={create.isPending}>
            {t("activity:invites.create")}
          </Button>
        </form>
      )}
      {invitations.isPending && (
        <Waiting>
          <SkeletonRows count={2} />
        </Waiting>
      )}
      {invitations.isSuccess && !rows.length && <p>{t("activity:invites.empty")}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {rows.map((invite) => (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div>
                <p>
                  {t("activity:invites.expires", {
                    date: formatDateTime(invite.expires_at, matchLocale(i18n.languages)),
                  })}
                </p>
                <p className="text-body text-text-muted">
                  {t(
                    invite.max_uses == null
                      ? "activity:invites.usesUnlimited"
                      : "activity:invites.uses",
                    {
                      // The number that decides between "use" and "uses", "time" and "times".
                      count: invite.max_uses ?? invite.use_count,
                      used: invite.use_count,
                      max: invite.max_uses,
                    },
                  )}
                </p>
              </div>
              {invite.revoked_at ? (
                <span>{t("activity:invites.revokedLabel")}</span>
              ) : (
                <Button
                  variant="outline"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(invite.id)}
                >
                  {t("activity:invites.revoke")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {invitations.hasNextPage && (
        <Button variant="outline" onClick={() => void invitations.fetchNextPage()}>
          {t("activity:manage.more")}
        </Button>
      )}
      {(create.error || revoke.error || invitations.error) && (
        <p role="alert">
          {t(
            errorKey(create.error || revoke.error || invitations.error, "activity:invites.failed"),
          )}
        </p>
      )}
    </section>
  );
}
