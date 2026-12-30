// A poll in the room (ADR 0011), after the web's PollCard: the question, the options with their
// counts and a bar behind each, and withdrawing the vote. A vote is never optimistic (ui-spec 9):
// the check moves when the server has answered. The result is the server's too: when the deadline
// passes, the card asks for the room to be read again instead of trusting this phone's clock.
import { formatDay, formatTime } from "@gatherx/i18n/time";
import Check from "lucide-react-native/icons/check";
import { createElement, useEffect, useEffectEvent, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { ChatMessage, ChatPoll } from "./models";

/** The longest wait setTimeout keeps (about 24.8 days); a later deadline sets no timer. */
const MAX_WAIT = 2 ** 31 - 1;
/** Reads of the room after a deadline passes, in case the server clock is a little behind. */
const MAX_REFRESHES = 5;

type Props = {
  message: ChatMessage;
  /** The activity ended or was cancelled: the poll can no longer change. */
  readOnly: boolean;
  onVote: (messageId: string, optionId: string | null) => Promise<void>;
  onExpire: () => void;
};

export function PollCard({ message, readOnly, onVote, onExpire }: Props) {
  const poll = message.poll;
  if (!poll) return null;
  return <Card id={message.id} question={message.body} poll={poll} open={!poll.closed && !readOnly} onVote={onVote} onExpire={onExpire} />;
}

type CardProps = Pick<Props, "onVote" | "onExpire"> & { id: string; question: string; poll: ChatPoll; open: boolean };

function Card({ id, question, poll, open, onVote, onExpire }: CardProps) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  /** What is being saved: an option, a withdrawal (null) or nothing (undefined). */
  const [saving, setSaving] = useState<string | null | undefined>(undefined);
  const [refreshes, setRefreshes] = useState(0);
  const busy = saving !== undefined;
  const closesAt = poll.closes_at;
  const expire = useEffectEvent(onExpire);

  useEffect(() => {
    if (!open || !closesAt || refreshes >= MAX_REFRESHES) return;
    const wait = refreshes === 0 ? Math.max(0, Date.parse(closesAt) - Date.now()) + 1_000 : 3_000;
    if (wait > MAX_WAIT) return;
    const timer = setTimeout(() => {
      expire();
      setRefreshes((count) => count + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [closesAt, open, refreshes]);

  async function choose(optionId: string | null) {
    if (busy || !open || optionId === poll.my_option_id) return;
    setSaving(optionId);
    await onVote(id, optionId);
    setSaving(undefined);
  }

  const deadline = !open
    ? t("chat:poll.closed")
    : closesAt
      ? t("chat:poll.closesAt", { when: `${formatDay(closesAt, locale)} ${formatTime(closesAt, locale)}` })
      : null;
  return (
    <View
      style={{ alignSelf: "stretch", gap: space.sm, padding: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <AppText variant="card">{question}</AppText>
      <View accessibilityRole="radiogroup" accessibilityLabel={question} style={{ gap: space.sm }}>
        {poll.options.map((option) => {
          const mine = option.id === poll.my_option_id;
          const share = poll.voters > 0 ? Math.round((option.votes / poll.voters) * 100) : 0;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: mine, disabled: !open, busy: saving === option.id }}
              accessibilityLabel={`${option.label}, ${option.votes} ${t("chat:poll.votesUnit")}`}
              disabled={!open}
              onPress={() => void choose(option.id)}
              style={({ pressed }) => ({
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
                borderRadius: radius.sm,
                borderWidth: 1,
                borderColor: mine ? colors.primary : colors.border,
                backgroundColor: pressed ? colors.pressed : undefined,
                overflow: "hidden",
              })}
            >
              <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${share}%`, backgroundColor: colors.primarySoft }} />
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: mine ? 0 : 2,
                  borderColor: colors.input,
                  backgroundColor: mine ? colors.primary : colors.surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {saving === option.id ? (
                  <ActivityIndicator size={14} color={mine ? colors.primaryFg : colors.text} />
                ) : (
                  mine && createElement(Check, { size: 14, strokeWidth: 3, color: colors.primaryFg })
                )}
              </View>
              <View style={{ flex: 1 }}>
                <AppText>{option.label}</AppText>
                {mine && <AppText variant="small" style={{ color: colors.text }}>{t("chat:poll.mine")}</AppText>}
              </View>
              <AppText variant="label" style={{ fontVariant: ["tabular-nums"] }}>{option.votes}</AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md }}>
        <AppText variant="small" style={{ flexShrink: 1 }}>{`${t("chat:poll.total", { count: poll.voters })} · ${t("chat:poll.anonymous")}`}</AppText>
        {open && poll.my_option_id !== null && (
          <Button variant="link" label={t("chat:poll.withdraw")} pending={saving === null} disabled={busy && saving !== null} onPress={() => void choose(null)} />
        )}
      </View>
      {busy ? (
        <AppText variant="small" accessibilityLiveRegion="polite">{t("chat:poll.saving")}</AppText>
      ) : (
        deadline !== null && <AppText variant="small">{deadline}</AppText>
      )}
    </View>
  );
}
