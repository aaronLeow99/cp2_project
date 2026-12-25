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
  /** The height of a header above the page. Without it, the keyboard covers that much of a long page's end. */
  headerHeight?: number;
  /** The page has another height, such as when the keyboard opens or closes. */
  onResize?: () => void;
  /** Safe-area edges to pad; a screen under a header or above the tab bar leaves those out. */
  edges?: Edge[];
};

/** A scrolling page on the theme background; the keyboard pushes the content up instead of covering it. */
export function Screen({ children, refreshing, onRefresh, centered = false, scroller, headerHeight = 0, onResize, edges = ["left", "right"] }: Props) {
  const { colors, space } = useTheme();
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
      <ScrollView
        ref={scroller}
        onLayout={onResize}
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
