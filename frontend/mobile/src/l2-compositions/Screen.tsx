import type { ReactNode, Ref } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { useTheme } from "../l0-foundations";
import { PullToRefresh } from "./PullToRefresh";

type Props = {
  children: ReactNode;
  /** Pull to refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Centre the content vertically, as on the sign-in screen. */
  centered?: boolean;
  /** To scroll the page from outside, such as to a field with an error. */
  scroller?: Ref<ScrollView>;
  /** Safe-area edges to pad; a screen under a header or above the tab bar leaves those out. */
  edges?: Edge[];
};

/** A scrolling page on the theme background; the keyboard pushes the content up instead of covering it. */
export function Screen({ children, refreshing, onRefresh, centered = false, scroller, edges = ["left", "right"] }: Props) {
  const { colors, space } = useTheme();
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        ref={scroller}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          padding: space.xl,
          justifyContent: centered ? "center" : "flex-start",
        }}
        refreshControl={
          onRefresh ? (
            <PullToRefresh refreshing={refreshing ?? false} onRefresh={onRefresh} />
          ) : undefined
        }
      >
        <View style={{ gap: space.lg }}>{children}</View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
