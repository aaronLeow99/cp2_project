import { RefreshControl, type RefreshControlProps } from "react-native";

import { useTheme } from "../l0-foundations";

/** Pull to refresh in the theme's colours: Android draws a white circle in both themes otherwise. */
export function PullToRefresh(props: RefreshControlProps) {
  const { colors } = useTheme();
  return <RefreshControl {...props} colors={[colors.text]} progressBackgroundColor={colors.surface} />;
}
