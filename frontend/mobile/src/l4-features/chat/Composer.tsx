// The message box (ui-spec 7.2 ChatComposer): grows to five lines, Enter adds a line and the button
// sends. The text stays as a draft until it is sent; a failed send stays in the room with Retry.
import ArrowUp from "lucide-react-native/icons/arrow-up";
import ChartNoAxesColumn from "lucide-react-native/icons/chart-no-axes-column";
import { createElement } from "react";
import { TextInput, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { IconButton } from "../../l1-controls";
import { useDrafts } from "../../lib/drafts-store";
import { useAppTranslation } from "../../lib/i18n";

const MAX_LENGTH = 1_000;
const LINE = 24;

type Props = { activityId: string; onSend: (body: string) => void; onPoll: (() => void) | undefined };

export function Composer({ activityId, onSend, onPoll }: Props) {
  const { t } = useAppTranslation();
  const { colors, fonts, space } = useTheme();
  const value = useDrafts(({ byRoom }) => byRoom[activityId] ?? "");
  const setDraft = useDrafts((state) => state.set);
  const body = value.trim();
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: space.xs, padding: space.sm }}>
      {onPoll && (
        <IconButton accessibilityLabel={t("chat:room.startPoll")} onPress={onPoll}>
          {createElement(ChartNoAxesColumn, { size: 20, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
      )}
      <TextInput
        multiline
        value={value}
        maxLength={MAX_LENGTH}
        accessibilityLabel={t("chat:room.messageLabel")}
        placeholder={t("chat:room.placeholder")}
        placeholderTextColor={colors.textMuted}
        cursorColor={colors.text}
        onChangeText={(text) => setDraft(activityId, text)}
        style={{
          flex: 1,
          minHeight: 48,
          maxHeight: 5 * LINE + 24,
          paddingHorizontal: space.lg,
          paddingVertical: 11,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: colors.input,
          backgroundColor: colors.surface,
          color: colors.text,
          fontFamily: fonts.regular,
          fontSize: 16,
          lineHeight: LINE,
          textAlignVertical: "center",
        }}
      />
      <IconButton
        accessibilityLabel={t("chat:room.send")}
        disabled={body === ""}
        backgroundColor={colors.primary}
        onPress={() => {
          setDraft(activityId, "");
          onSend(body);
        }}
      >
        {createElement(ArrowUp, { size: 20, strokeWidth: 2, color: colors.primaryFg })}
      </IconButton>
    </View>
  );
}
