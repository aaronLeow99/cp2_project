// The gear checklist, after the web's GearListPanel: on the activity page to use it, on the Manage page
// with the host's tools. Personal items have a check of the viewer's own; a shared item
// is brought by one person (INV-28).
import { useEffect, useRef, useState } from "react";
import { AppState, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row, Skeleton } from "../../l1-controls";
import { CheckRow, ErrorState, Notice, Sheet, TextField } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { gearLabel, gearListIssue } from "../../lib/schemas";
import { useGear, useGearMutation, type GearItem } from "./api";
import { AddGear } from "./GearInputs";

const LOOK_MS = 400;
/** A changed name counts as seen after about 1.6 s on screen, as on the web. */
const LOOKS = 4;
const MAX_WAIT = 2 ** 31 - 1;

/** "Modified": the host renamed an item this viewer has claimed. It goes once they have seen it. */
function Modified({ item, activityId }: { item: GearItem; activityId: string }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const { height } = useWindowDimensions();
  const { mutate } = useGearMutation(activityId);
  const badge = useRef<View>(null);
  useEffect(() => {
    let looks = 0;
    const timer = setInterval(() => {
      badge.current?.measureInWindow((_x, y, _width, size) => {
        looks = AppState.currentState === "active" && size > 0 && y >= 0 && y + size <= height ? looks + 1 : 0;
        if (looks < LOOKS) return;
        clearInterval(timer);
        mutate({ action: "seen", itemId: item.id, version: item.label_version });
      });
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [height, item.id, item.label_version, mutate]);
  return (
    <View ref={badge} collapsable={false} style={{ alignSelf: "flex-start", paddingHorizontal: space.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
      <AppText variant="small" style={{ color: colors.text }}>{t("activity:gear.modified")}</AppText>
    </View>
  );
}

/**
 * The checklist on the activity page, and with `manage` the host's tools on the Manage page: add, rename
 * and delete until the activity starts. The server says what this viewer may do.
 */
export function GearList({ activity, offerUntil, manage = false }: { activity: Activity; offerUntil: string | null; manage?: boolean }) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const { data, isPending, isError, isFetching, refetch } = useGear(activity.id);
  const mutation = useGearMutation(activity.id);
  const [dialog, setDialog] = useState<{ mode: "rename" | "delete"; item: GearItem; open: boolean }>();
  const [label, setLabel] = useState("");
  const [issue, setIssue] = useState<TranslationKey>();

  // What the viewer may do changes at the start, at the end and when an offer runs out.
  useEffect(() => {
    const now = Date.now();
    const timers = [activity.starts_at, activity.ends_at, offerUntil]
      .map((time) => Date.parse(time ?? "") - now)
      .filter((wait) => wait > 0 && wait < MAX_WAIT)
      .map((wait) => setTimeout(() => void refetch(), wait));
    return () => timers.forEach(clearTimeout);
  }, [activity.starts_at, activity.ends_at, offerUntil, refetch]);

  if (isPending) return <Skeleton style={{ height: 120, borderRadius: radius.lg }} />;
  if (isError && !data)
    return <ErrorState message={t("activity:gear.failure")} retryLabel={t("common:retry")} busy={isFetching} onRetry={() => void refetch()} />;
  if (!data || (!manage && data.items.length === 0)) return null;

  const items = data.items;
  const personal = items.filter(({ kind }) => kind === "personal");
  const sent = mutation.variables;
  const acting = mutation.isPending && sent && "itemId" in sent && sent.action !== "seen" ? sent.itemId : null;
  const tools = manage && data.can_manage;
  const error = mutation.isError ? t(errorKey(mutation.error, "activity:gear.failure")) : "";

  function open(mode: "rename" | "delete", item: GearItem) {
    setDialog({ mode, item, open: true });
    setLabel(item.label);
    setIssue(undefined);
    mutation.reset();
  }
  function close() {
    setDialog((state) => state && { ...state, open: false });
    mutation.reset();
  }
  async function confirm() {
    if (!dialog || mutation.isPending) return;
    const { item, mode } = dialog;
    try {
      if (mode === "delete") await mutation.mutateAsync({ action: "delete", itemId: item.id });
      else {
        const parsed = gearLabel.safeParse(label);
        const problem = parsed.success
          ? gearListIssue(items.map((entry) => (entry.id === item.id ? { ...entry, label: parsed.data } : entry)))
          : "activity:gear.required";
        setIssue(problem);
        if (problem || !parsed.success) return;
        await mutation.mutateAsync({ action: "rename", itemId: item.id, label: parsed.data });
      }
      close();
    } catch {
      // The sheet stays open and says why.
    }
  }
  const itemTools = (item: GearItem) =>
    tools && (
      <Row>
        <Button variant="outline" label={t("activity:gear.rename")} accessibilityLabel={`${t("activity:gear.rename")}: ${item.label}`} onPress={() => open("rename", item)} />
        <Button variant="outline" label={t("activity:gear.remove")} accessibilityLabel={`${t("activity:gear.remove")}: ${item.label}`} onPress={() => open("delete", item)} />
      </Row>
    );

  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <AppText variant="heading">{t("activity:gear.title")}</AppText>
      {personal.length > 0 && (
        <AppText variant="muted">{t("activity:gear.checked", { checked: personal.filter(({ checked }) => checked).length, total: personal.length })}</AppText>
      )}
      {!data.can_use && !data.can_manage && <AppText variant="muted">{t("activity:gear.readOnly")}</AppText>}
      {manage && !data.can_manage && data.can_use && <AppText variant="muted">{t("activity:gear.locked")}</AppText>}
      {items.length === 0 && <AppText variant="muted">{t("activity:gear.empty")}</AppText>}
      {items.map((item) =>
        item.kind === "personal" ? (
          <View key={item.id}>
            <CheckRow
              label={item.label}
              checked={item.checked}
              disabled={!data.can_use || acting !== null}
              onPress={() => mutation.mutate({ action: item.checked ? "uncheck" : "check", itemId: item.id })}
            />
            {itemTools(item)}
          </View>
        ) : (
          <View key={item.id} style={{ gap: space.xs }}>
            <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText>{item.label}</AppText>
                <AppText variant="muted">{item.claimant_name ? t("activity:gear.claimant", { name: item.claimant_name }) : t("activity:gear.shared")}</AppText>
                {item.modified && <Modified key={item.label_version} item={item} activityId={activity.id} />}
              </View>
              {data.can_use && (item.claimed_by_me || !item.claimant_name) && (
                <Button
                  variant="outline"
                  label={t(item.claimed_by_me ? "activity:gear.release" : "activity:gear.claim")}
                  accessibilityLabel={`${t(item.claimed_by_me ? "activity:gear.release" : "activity:gear.claim")}: ${item.label}`}
                  pending={acting === item.id}
                  disabled={acting !== null && acting !== item.id}
                  onPress={() => mutation.mutate({ action: item.claimed_by_me ? "release" : "claim", itemId: item.id })}
                />
              )}
            </View>
            {itemTools(item)}
          </View>
        ),
      )}
      {tools && <AddGear items={items} disabled={mutation.isPending} onAdd={(body) => mutation.mutateAsync({ action: "add", body })} />}
      <Notice tone="error" message={dialog?.open ? "" : error} />
      {dialog && (
        <Sheet
          visible={dialog.open}
          title={dialog.mode === "delete" ? t("activity:gear.deleteTitle", { label: dialog.item.label }) : t("activity:gear.rename")}
          onClose={close}
          closeLabel={t("activity:gear.cancel")}
          footer={
            <Button
              variant={dialog.mode === "delete" ? "danger" : "primary"}
              label={t(dialog.mode === "delete" ? "activity:gear.remove" : "activity:gear.save")}
              pending={mutation.isPending}
              onPress={() => void confirm()}
            />
          }
        >
          {dialog.mode === "delete" ? (
            <AppText>{dialog.item.claimant_name ? t("activity:gear.deleteClaimed", { name: dialog.item.claimant_name }) : t("activity:gear.deleteFree")}</AppText>
          ) : (
            <TextField
              label={t("activity:gear.name")}
              value={label}
              onChangeText={(text) => {
                setLabel(text);
                setIssue(undefined);
              }}
              error={issue ? t(issue) : undefined}
            />
          )}
          <Notice tone="error" message={error} />
        </Sheet>
      )}
    </View>
  );
}
