// The full-screen frame of a three-step form (LAYOUT, Android part: Create, edit): a close button and
// the title, the steps, one step's fields, and the actions fixed at the bottom above the keyboard.
import X from "lucide-react-native/icons/x";
import { createElement, useEffect, useRef, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../l0-foundations";
import { AppText, IconButton } from "../../l1-controls";
import { useAppTranslation } from "../../lib/i18n";
import type { Step } from "./steps";

const SECTIONS = ["activity:create.sections.idea", "activity:create.sections.when", "activity:create.sections.spots"] as const;
const STEPS: readonly Step[] = [0, 1, 2];

type Props = {
  title: string;
  onClose: () => void;
  step: Step;
  /** A press on a step. The form decides whether it may leave the current one. */
  onStep: (step: Step) => void;
  /** Changes when a check failed at a field that is not typed: the step scrolls back to its top. */
  missed?: number;
  /** Above the fields, such as a notice. */
  notice?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
};

export function StepFrame({ title, onClose, step, onStep, missed = 0, notice, children, footer }: Props) {
  const { t } = useAppTranslation();
  const { colors, fonts, space } = useTheme();
  const insets = useSafeAreaInsets();
  const page = useRef<ScrollView>(null);
  useEffect(() => {
    if (missed > 0) page.current?.scrollTo({ y: 0 });
  }, [missed]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xs }}>
        <IconButton accessibilityLabel={t("common:close")} onPress={onClose}>
          {createElement(X, { size: 24, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
        <AppText variant="card" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{title}</AppText>
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.xl }}>
        {STEPS.map((index) => {
          const selected = index === step;
          return (
            <Pressable
              key={index}
              accessibilityRole="tab"
              accessibilityLabel={`${t("app:create.step", { number: index + 1 })}: ${t(SECTIONS[index])}`}
              accessibilityState={{ selected }}
              onPress={() => onStep(index)}
              style={{ flex: 1, minHeight: 48, justifyContent: "center", gap: space.xs }}
            >
              <View style={{ height: 4, borderRadius: 2, backgroundColor: index <= step ? colors.primary : colors.border }} />
              <AppText variant="small" style={{ color: selected ? colors.text : colors.textMuted, fontFamily: selected ? fonts.semibold : fonts.regular }}>{`0${index + 1}`}</AppText>
            </Pressable>
          );
        })}
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={page} key={step} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ padding: space.xl, gap: space.xl }}>
          {notice}
          <AppText variant="title">{t(SECTIONS[step])}</AppText>
          {children}
        </ScrollView>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            gap: space.sm,
            paddingHorizontal: space.xl,
            paddingTop: space.md,
            paddingBottom: insets.bottom + space.md,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            backgroundColor: colors.surface,
          }}
        >
          {footer}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
