// History (A1.07), after the web's HistoryRoute: what the user joined and what they hosted, by month.
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Screen, Tabs } from "../../l2-compositions";
import { useMe } from "../../l4-features/auth/use-me";
import { Hosted } from "../../l4-features/history/Hosted";
import { Joined } from "../../l4-features/history/Joined";
import { useAppTranslation } from "../../lib/i18n";

export default function HistoryScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const me = useMe().data;
  const [tab, setTab] = useState("participation");
  if (!me?.username) return null;
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <View style={{ marginHorizontal: -space.xl }}>
        <Tabs
          inset="xl"
          items={[
            { key: "participation", label: t("history:participation") },
            { key: "hosting", label: t("history:hosting") },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      {tab === "hosting" ? <Hosted userId={me.id} /> : <Joined username={me.username} />}
    </Screen>
  );
}
