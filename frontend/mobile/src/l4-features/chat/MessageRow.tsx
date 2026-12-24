// One row of a room: its day heading, then a message, a poll or a notice (ui-spec 7.2), after the
// web's MessageRow. Everything a member types is shown as plain text (INV-22).
import { formatTime } from "@gatherx/i18n/time";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import { createElement, memo } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar, Button } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { ChatMessage } from "./models";
import { PollCard } from "./PollCard";
import { dayLabel, noticeText, type NoticeRow, type PendingMessage, type TextRow, type TimelineRow } from "./timeline";

export type RoomActions = {
  readOnly: boolean;
  onRetry: (clientId: string) => void;
  /** Reports its own failure and never rejects. */
  onVote: (messageId: string, optionId: string | null) => Promise<void>;
  /** A poll's deadline has passed: read the room again. */
  onExpire: () => void;
};

function isPending(message: ChatMessage | PendingMessage): message is PendingMessage {
  return "clientId" in message;
}

/** What a notice says, in the active language. */
export function useNoticeLine() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  // `t` is typed per key; a notice picks its key at run time, so it is called through this type.
  const say = t as unknown as (key: string, values: Record<string, string>) => string;
  return (message: ChatMessage) => {
    const { key, values } = noticeText(message, locale);
    return say(key, values);
  };
}

function DayHeading({ instant, now }: { instant: string; now: Date }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  return (
    <View style={{ alignItems: "center", paddingVertical: space.md }}>
      <AppText variant="small" style={{ paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surfaceMuted }}>
        {dayLabel(instant, now, locale, { today: t("chat:room.today"), yesterday: t("chat:room.yesterday") })}
      </AppText>
    </View>
  );
}

function Notice({ row }: { row: NoticeRow }) {
  const line = useNoticeLine();
  const { colors, radius, space } = useTheme();
  return (
    <View
      style={{
        alignSelf: "center",
        maxWidth: 448,
        marginVertical: space.sm,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
      }}
    >
      <AppText variant="muted" style={{ textAlign: "center" }}>{line(row.message)}</AppText>
    </View>
  );
}

function Sender({ message }: { message: ChatMessage }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.xs }}>
      <AppText variant="small" style={{ flexShrink: 1, color: colors.text }}>{message.sender_name ?? t("chat:room.deletedUser")}</AppText>
      {message.sender_is_organiser === true && (
        <AppText variant="small" style={{ paddingHorizontal: space.sm, borderRadius: 8, borderWidth: 1, borderColor: colors.border, color: colors.text }}>
          {t("chat:room.hostTag")}
        </AppText>
      )}
    </View>
  );
}

function Bubble({ row, actions }: { row: TextRow; actions: RoomActions }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  const { message, own, showSender } = row;
  const status = isPending(message) ? message.status : "sent";
  const poll = !isPending(message) && message.kind === "poll" ? message : null;
  return (
    <View style={{ flexDirection: "row", justifyContent: own ? "flex-end" : "flex-start", gap: space.sm, paddingTop: showSender ? space.sm : 2 }}>
      {!own && (
        <View style={{ width: 32, paddingTop: 20 }}>
          {showSender && !isPending(message) && <Avatar name={message.sender_name ?? t("chat:room.deletedUser")} size={32} />}
        </View>
      )}
      <View style={{ flexShrink: 1, width: poll ? "86%" : undefined, maxWidth: poll ? 384 : "78%", alignItems: own ? "flex-end" : "flex-start" }}>
        {!own && showSender && !isPending(message) && <Sender message={message} />}
        {poll ? (
          <PollCard message={poll} readOnly={actions.readOnly} onVote={actions.onVote} onExpire={actions.onExpire} />
        ) : (
          <View
            style={{
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
              borderRadius: radius.md,
              borderWidth: own ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: own ? colors.primary : colors.surface,
              opacity: status === "sending" ? 0.6 : 1,
            }}
          >
            <AppText style={{ color: own ? colors.primaryFg : colors.text }}>{message.body}</AppText>
          </View>
        )}
        {status === "failed" && isPending(message) ? (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            {createElement(TriangleAlert, { size: 16, strokeWidth: 1.75, color: colors.danger })}
            <AppText variant="error">{t("chat:room.notSent")}</AppText>
            <Button variant="link" label={t("chat:room.retry")} onPress={() => actions.onRetry(message.clientId)} />
          </View>
        ) : (
          <AppText variant="small" style={{ marginTop: 2 }}>
            {isPending(message) ? t("chat:room.sending") : formatTime(message.created_at, locale)}
          </AppText>
        )}
      </View>
    </View>
  );
}

export const MessageRow = memo(function MessageRow({ row, now, actions }: { row: TimelineRow; now: Date; actions: RoomActions }) {
  const { space } = useTheme();
  return (
    <View style={{ paddingHorizontal: space.lg }}>
      {row.day !== null && <DayHeading instant={row.day} now={now} />}
      {row.kind === "notice" ? <Notice row={row} /> : <Bubble row={row} actions={actions} />}
    </View>
  );
});
