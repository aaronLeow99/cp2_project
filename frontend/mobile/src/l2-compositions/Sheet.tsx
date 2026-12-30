import { BlurTargetView } from "expo-blur";
import X from "lucide-react-native/icons/x";
import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, type Text, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { easing, gestureSpring, motion, useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";
import { Button } from "../l1-controls/Button";
import { IconButton } from "../l1-controls/IconButton";
import { PictureGlass } from "./GlassBar";
import { moveReaderTo } from "./reader-focus";
import { dragCloses, goesBackUp } from "./sheet-drag";

/** The place of the open sheet and its scrim, as a plain style. */
const OPEN = { opacity: 1, transform: [{ translateY: 0 }] };

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** Called once it has left the screen. A screen reader can only be moved from then on: the page was behind it. */
  onClosed?: () => void;
  closeLabel: string;
  /** Kept in view above the content while it scrolls, such as a search box. */
  header?: ReactNode;
  children: ReactNode;
  /** Actions kept in view while the content scrolls, such as Save. */
  footer?: ReactNode;
  /**
   * A picture across the top instead of the title, with the handle and the close button on it. The
   * content then says the title itself, and the footer keeps its own space.
   */
  cover?: ReactNode;
  /** The cover is a host's photo now, not a drawn picture. */
  coverIsPhoto?: boolean;
  /** Drawn over the sheet, such as messages: those of the app are behind it. */
  overlay?: ReactNode;
};

/**
 * The one overlay of the app (ui-spec 6.1): a sheet that rises from the bottom, with a title, a handle
 * to drag it down, and a close button. Android back and a press outside close it too.
 */
export function Sheet(props: Props) {
  // The sheet stays mounted while it leaves.
  const [mounted, setMounted] = useState(props.visible);
  if (props.visible && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={props.onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SheetBody
          {...props}
          onGone={() => {
            setMounted(false);
            props.onClosed?.();
          }}
        />
      </GestureHandlerRootView>
    </Modal>
  );
}

function SheetBody({ visible, title, onClose, closeLabel, header, children, footer, cover, coverIsPhoto = false, overlay, onGone }: Props & { onGone: () => void }) {
  const { colors, radius, space } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const reduced = useReducedMotion();
  /** 1 while closed, 0 while open. */
  const away = useSharedValue(1);
  const drag = useSharedValue(0);
  const height = useSharedValue(window.height);
  /** Counts the drags that asked to close. */
  const [asked, setAsked] = useState(0);
  /**
   * True once it has arrived. While the app is busy, Reanimated can miss the end of an animation and go back to
   * the style a view was first drawn with, here a sheet that is still away. From then on that style is `OPEN`;
   * a drag and the way out still move it.
   */
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    // Opened again before it had left: a drag that closed it must not leave it lowered.
    if (visible) drag.set(0);
    const duration = reduced ? motion.reduced : visible ? motion.sheetIn : motion.sheetOut;
    const [x1, y1, x2, y2] = visible ? easing.enter : easing.exit;
    away.set(
      withTiming(visible ? 0 : 1, { duration, easing: Easing.bezier(x1, y1, x2, y2) }, (finished) => {
        if (!finished) return;
        if (visible) scheduleOnRN(setArrived, true);
        else scheduleOnRN(onGone);
      }),
    );
    // Only a change of `visible` starts an animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // The owner of the sheet may refuse, such as while it saves: then the sheet goes back up.
  useEffect(() => {
    if (goesBackUp(asked, visible)) drag.set(withSpring(0, gestureSpring));
    // Only a drag that asked to close is answered here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  // The next step of an open sheet starts at its title: a screen reader would otherwise stay at the place of the
  // button that was pressed, now perhaps the one that confirms. It picks its own place first when the pressed button
  // goes away, so this waits for that.
  const heading = useRef<Text>(null);
  const picture = useRef<View>(null);
  const titled = useRef(cover ? undefined : title);
  useEffect(() => {
    const now = cover ? undefined : title;
    if (now === titled.current) return;
    titled.current = now;
    if (now === undefined) return;
    return moveReaderTo(heading);
    // Only a new title starts it, not every new picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cover === undefined, title]);
  const askToClose = () => {
    onClose();
    setAsked((count) => count + 1);
  };

  const pan = Gesture.Pan()
    .activeOffsetY(8)
    .failOffsetX([-24, 24])
    .onUpdate(({ translationY }) => {
      drag.set(Math.max(0, translationY));
    })
    .onFinalize(({ translationY, velocityY }, finished) => {
      if (finished && dragCloses(translationY, velocityY, height.get())) scheduleOnRN(askToClose);
      else drag.set(withSpring(0, { ...gestureSpring, velocity: velocityY }));
    });

  const panel = useAnimatedStyle(() =>
    reduced
      ? { opacity: 1 - away.get(), transform: [{ translateY: drag.get() }] }
      : { opacity: 1, transform: [{ translateY: drag.get() + away.get() * (height.get() - drag.get()) }] },
  );
  const scrim = useAnimatedStyle(() => ({ opacity: 1 - away.get() }));

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }}>
      <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.scrim }, scrim, arrived && OPEN]}>
        <Pressable accessible={false} importantForAccessibility="no" onPress={onClose} style={{ flex: 1 }} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        onLayout={({ nativeEvent }) => height.set(nativeEvent.layout.height)}
        style={[
          {
            maxHeight: "88%",
            flexShrink: 1,
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            borderWidth: 1,
            borderBottomWidth: 0,
            borderColor: colors.border,
            overflow: "hidden",
            paddingBottom: insets.bottom + (cover ? 0 : space.lg),
          },
          panel,
          arrived && OPEN,
        ]}
      >
        <GestureDetector gesture={pan}>
          <View collapsable={false} style={cover ? undefined : { paddingHorizontal: space.xl, paddingBottom: space.md }}>
            {cover && <BlurTargetView ref={picture}>{cover}</BlurTargetView>}
            <View
              style={[
                { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginTop: space.sm, marginBottom: space.md, backgroundColor: colors.input },
                cover ? { position: "absolute", top: 0, backgroundColor: colors.textMuted } : undefined,
              ]}
            />
            {!cover && <AppText ref={heading} variant="heading">{title}</AppText>}
          </View>
        </GestureDetector>
        {cover && (
          <View style={{ position: "absolute", top: space.md, right: space.md }}>
            <PictureGlass below={{ target: picture, isPhoto: coverIsPhoto }}>
              <IconButton accessibilityLabel={closeLabel} onPress={onClose}>
                {createElement(X, { size: 20, strokeWidth: 1.75, color: colors.text })}
              </IconButton>
            </PictureGlass>
          </View>
        )}
        {header !== undefined && <View style={{ paddingHorizontal: space.xl, paddingBottom: space.md, gap: space.sm }}>{header}</View>}
        <ScrollView
          // Other content starts at its top.
          key={cover ? "cover" : "title"}
          style={{ flexGrow: 0, flexShrink: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[{ paddingHorizontal: space.xl, gap: space.sm }, cover ? { paddingVertical: space.lg } : undefined]}
        >
          {children}
        </ScrollView>
        <View style={cover ? { borderTopWidth: 1, borderTopColor: colors.border } : { paddingHorizontal: space.xl, paddingTop: space.md, gap: space.sm }}>
          {footer}
          {!cover && <Button variant="outline" label={closeLabel} onPress={onClose} />}
        </View>
      </Animated.View>
      {overlay}
    </KeyboardAvoidingView>
  );
}
