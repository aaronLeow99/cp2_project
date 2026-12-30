// The host's invitations, after the web's InviteManager. The server shows a link's token once, when the
// invitation is made, so the link stays on the page until the host leaves it.
import { formatDateTime, fromLocalInput, toLocalInput } from "@gatherx/i18n/time";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Card, Skeleton } from "../../l1-controls";
import { DateField, EmptyState, ErrorState, Notice, TextField, TimeField } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { apiUrl } from "../auth/session";
import { ListPanel } from "../manage/ListPanel";
import { inviteLink } from "../share/links";
import { useCopyLink } from "../share/use-copy-link";
import { createInvite, inviteListKey, revokeInvite, useInviteList } from "./api";

/** An invitation lasts at most this long, and never past the start (the server's rule). */
const LONGEST = 7 * 86_400_000;
/** The end of a chosen day, until the host picks a time. */
const DAY_END = "23:59";

export function InviteManager({ activity, beforeStart }: { activity: Activity; beforeStart: boolean }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { radius, space } = useTheme();
  const client = useQueryClient();
  const invitations = useInviteList(activity.id);
  const clipboard = useCopyLink();
  const [openedAt] = useState(() => Date.now());
  const [limit, setLimit] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [created, setCreated] = useState<{ id: string; link: string }>();

  const latest = Math.min(Date.parse(activity.starts_at), openedAt + LONGEST);
  const chosen = day ? fromLocalInput(`${day}T${time || DAY_END}`) : null;
  const expiresAt = chosen ? new Date(Math.min(Date.parse(chosen), latest)).toISOString() : undefined;
  const refresh = () => client.invalidateQueries({ queryKey: inviteListKey(activity.id) });
  const create = useMutation({
    mutationFn: () => createInvite(activity.id, { max_uses: limit ? Number(limit) : undefined, expires_at: expiresAt }),
    onSuccess: ({ id, token }) => {
      setCreated({ id, link: inviteLink(apiUrl, activity.public_slug, token) });
      return refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeInvite(activity.id, id),
    onSuccess: (_, id) => {
      if (id === created?.id) setCreated(undefined);
    },
    onSettled: refresh,
  });
  const rows = invitations.data?.pages.flatMap(({ items }) => items) ?? [];
  const canCreate = activity.visibility === "invite_only" && activity.status === "published" && beforeStart;
  const failure = create.error ?? revoke.error;

  return (
    <>
      {created && (
        <Card>
          <AppText variant="label" accessibilityLiveRegion="polite">{t("activity:invites.linkOnce")}</AppText>
          <AppText variant="muted" selectable>{created.link}</AppText>
          <Button variant="primary" label={t("activity:invites.copy")} onPress={() => void clipboard.copy(created.link)} />
        </Card>
      )}
      {canCreate && (
        <Card>
          <DateField
            label={t("activity:invites.expiresOptional")}
            hint={t("activity:invites.expiryHint", { date: formatDateTime(new Date(latest), locale) })}
            value={day}
            min={toLocalInput(new Date(openedAt)).slice(0, 10)}
            max={toLocalInput(new Date(latest)).slice(0, 10)}
            placeholder={t("activity:create.choose")}
            onChange={setDay}
          />
          {day !== "" && <TimeField label={t("activity:summary.time")} value={time || DAY_END} placeholder={t("activity:create.choose")} onChange={setTime} />}
          <TextField
            label={t("activity:invites.limitOptional")}
            value={limit}
            keyboardType="number-pad"
            onChangeText={(text) => setLimit(text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6))}
          />
          <Button variant="outline" label={t("activity:invites.create")} pending={create.isPending} onPress={() => create.mutate()} />
        </Card>
      )}
      <Notice tone="error" message={failure ? t(errorKey(failure, "activity:invites.failed")) : ""} />
      {invitations.isPending && <Skeleton style={{ height: 120, borderRadius: radius.lg }} />}
      {invitations.isError && !invitations.data && (
        <ErrorState
          message={t(errorKey(invitations.error, "activity:invites.failed"))}
          retryLabel={t("common:retry")}
          busy={invitations.isFetching}
          onRetry={() => void invitations.refetch()}
        />
      )}
      {invitations.data && rows.length === 0 && <EmptyState message={t("activity:invites.empty")} />}
      {rows.length > 0 && (
        <ListPanel>
          {rows.map((invite) => {
            const expires = t("activity:invites.expires", { date: formatDateTime(invite.expires_at, locale) });
            return (
              <ListPanel.Row key={invite.id}>
                <View style={{ flexGrow: 1, flexBasis: 160, gap: space.xs / 2 }}>
                  <AppText>{expires}</AppText>
                  <AppText variant="muted">
                    {invite.max_uses === null
                      ? t("activity:invites.usesUnlimited", { count: invite.use_count, used: invite.use_count })
                      : t("activity:invites.uses", { count: invite.max_uses, used: invite.use_count, max: invite.max_uses })}
                  </AppText>
                </View>
                {invite.revoked_at ? (
                  <AppText variant="muted">{t("activity:invites.revokedLabel")}</AppText>
                ) : (
                  <Button
                    variant="outline"
                    label={t("activity:invites.revoke")}
                    accessibilityLabel={`${t("activity:invites.revoke")}: ${expires}`}
                    pending={revoke.isPending && revoke.variables === invite.id}
                    disabled={revoke.isPending && revoke.variables !== invite.id}
                    onPress={() => revoke.mutate(invite.id)}
                  />
                )}
              </ListPanel.Row>
            );
          })}
        </ListPanel>
      )}
      {invitations.hasNextPage && (
        <Button variant="outline" label={t("activity:manage.more")} pending={invitations.isFetchingNextPage} onPress={() => void invitations.fetchNextPage()} />
      )}
      {clipboard.sheet}
    </>
  );
}
