// "Pinned activity types" (A1.03a), after the web's PinsDialog: reorder the 1 to 3 pinned types,
// give each interest a level from 1 to 5, pin or unpin, remove an interest. The pins show on
// Explore's tabs and in For You. A fresh draft on each open, so a cancelled edit never comes back.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Plus from "lucide-react-native/icons/plus";
import { createElement, useState } from "react";
import { Pressable, View } from "react-native";

import { useAppTranslation } from "../../lib/i18n";
import { categorySelectionSchema } from "../../lib/schemas";
import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { CheckRow, Notice, Select, Sheet } from "../../l2-compositions";
import { useMe } from "../auth/use-me";
import { useCategories } from "../onboarding/mobile";
import { categoryIcon } from "../../l0-foundations/category-visual";
import { useCategoryPrefs, useSaveCategories } from "./mobile";
import { movePin, removeInterest, rowRules, setLevel, togglePin, validPins, type Interest } from "./pins";

type Category = { id: string; code: string; name: string; icon?: string };
const LEVELS = [1, 2, 3, 4, 5] as const;

/** The editor's state: `show` opens it once the categories, pins and profile load; `sheet` is the dialog. */
export function usePinsEditor(onSaved: (unpinned: string[]) => void) {
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const ready = categories.isSuccess && prefs.isSuccess && me.data != null;
  const sheet =
    open && ready && me.data ? (
      <PinsSheet
        categories={categories.data}
        pinned={prefs.data.category_ids}
        interests={me.data.interests}
        onClose={() => setOpen(false)}
        onSaved={onSaved}
      />
    ) : null;
  return { ready, show: () => setOpen(true), sheet };
}

/** A "+" button that opens the editor. */
export function PinsEditorButton({ onSaved }: { onSaved: (unpinned: string[]) => void }) {
  const { t } = useAppTranslation();
  const { colors, radius } = useTheme();
  const editor = usePinsEditor(onSaved);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("explore:pins.edit")}
        disabled={!editor.ready}
        onPress={editor.show}
        style={{ width: 48, height: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center", opacity: editor.ready ? 1 : 0.5 }}
      >
        {createElement(Plus, { size: 24, color: colors.text })}
      </Pressable>
      {editor.sheet}
    </>
  );
}

function PinsSheet({
  categories,
  pinned,
  interests,
  onClose,
  onSaved,
}: {
  categories: Category[];
  pinned: string[];
  interests: Interest[];
  onClose: () => void;
  onSaved: (unpinned: string[]) => void;
}) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const save = useSaveCategories();
  const byId = new Map(categories.map((category) => [category.id, category]));
  // Pins from before levels were required have no interest: they are dropped on save.
  const [legacy] = useState(() => pinned.filter((id) => byId.has(id) && !interests.some((item) => item.category_id === id)));
  const [selected, setSelected] = useState<Interest[]>(() => interests.filter(({ category_id }) => byId.has(category_id)));
  const [ids, setIds] = useState<string[]>(() => pinned.filter((id) => byId.has(id)));
  const [announcement, setAnnouncement] = useState("");
  const name = (category: Category) => (isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name);
  const valid = validPins(ids, selected);
  const full = ids.length >= 3;
  const saving = save.isPending;

  const move = (index: number, step: -1 | 1) => {
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    const category = byId.get(ids[index]);
    setIds(movePin(ids, index, step));
    if (category) setAnnouncement(t("explore:pins.moved", { name: name(category), position: target + 1, count: ids.length }));
  };

  const submit = () => {
    const result = categorySelectionSchema.safeParse({ interests: selected, pins: valid });
    if (!result.success || saving) return;
    save.mutate(result.data, {
      onSuccess: () => {
        const dropped = legacy
          .filter((id) => !result.data.interests.some(({ category_id }) => category_id === id))
          .flatMap((id) => (byId.get(id) ? [name(byId.get(id) as Category)] : []));
        onSaved(dropped);
        onClose();
      },
    });
  };

  const box = { gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface } as const;

  return (
    <Sheet
      visible
      title={t("explore:pins.title")}
      closeLabel={t("explore:pins.cancel")}
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <View style={{ gap: space.sm }}>
          {valid.length === 0 && <AppText variant="muted">{t("explore:pins.min")}</AppText>}
          {save.isError && <Notice tone="error" message={t("errors:explore.pinsFailed")} />}
          <Button
            variant="primary"
            label={t(saving ? "explore:pins.saving" : "explore:pins.save")}
            disabled={valid.length === 0 || saving}
            onPress={submit}
          />
        </View>
      }
    >
      <AppText variant="muted">{t("explore:pins.description")}</AppText>
      <AppText variant="label" accessibilityRole="header">{t("explore:pins.order")}</AppText>
      {ids.length === 0 ? (
        <AppText variant="muted">{t("explore:pins.min")}</AppText>
      ) : (
        ids.map((id, index) => {
          const category = byId.get(id);
          if (!category) return null;
          const label = name(category);
          const arrow = (step: -1 | 1, icon: typeof ArrowUp, key: "up" | "down") => {
            const edge = step === -1 ? index === 0 : index === ids.length - 1;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(`explore:pins.${key}`, { name: label })}
                accessibilityState={{ disabled: saving || edge }}
                disabled={saving}
                onPress={() => move(index, step)}
                style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center", opacity: edge ? 0.4 : 1 }}
              >
                {createElement(icon, { size: 22, color: colors.text })}
              </Pressable>
            );
          };
          return (
            <View key={id} style={{ ...box, flexDirection: "row", alignItems: "center", paddingVertical: 0, paddingRight: 0 }}>
              <AppText variant="muted" style={{ width: 20 }}>{index + 1}</AppText>
              {createElement(categoryIcon(category.icon), { size: 20, color: colors.text })}
              <AppText numberOfLines={1} style={{ flex: 1 }}>{label}</AppText>
              {arrow(-1, ArrowUp, "up")}
              {arrow(1, ArrowDown, "down")}
            </View>
          );
        })
      )}
      <View accessibilityLiveRegion="polite" style={{ height: 0, overflow: "hidden" }}>
        <AppText>{announcement}</AppText>
      </View>

      <AppText variant="label" accessibilityRole="header">{t("explore:pins.pick")}</AppText>
      <AppText variant="muted">{full ? t("explore:pins.max") : t("explore:pins.hint")}</AppText>
      {(ids.length === 1 || valid.length === 1) && <AppText variant="muted">{t("explore:pins.last")}</AppText>}
      {ids.some((id) => !selected.some((item) => item.category_id === id)) && (
        <AppText variant="muted">{t("explore:pins.legacyHint")}</AppText>
      )}
      {categories.map((category) => {
        const label = name(category);
        const rules = rowRules(category.id, ids, selected);
        return (
          <View key={category.id} style={box}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              {createElement(categoryIcon(category.icon), { size: 20, color: colors.text })}
              <AppText variant="label" style={{ flex: 1 }}>{label}</AppText>
            </View>
            <CheckRow
              label={t("explore:pins.pin")}
              checked={rules.pinned}
              disabled={saving || rules.pinDisabled}
              onPress={() => setIds(togglePin(ids, category.id))}
            />
            <Select
              label={t("explore:pins.levelFor", { name: label })}
              value={rules.level === undefined ? "" : String(rules.level)}
              options={LEVELS.map((level) => ({ value: String(level), label: t("explore:pins.level", { level }) }))}
              onChange={(value) => setSelected(setLevel(selected, category.id, Number(value)))}
              placeholder={t(rules.pinned ? "explore:pins.needsLevel" : "explore:pins.chooseLevel")}
              closeLabel={t("common:close")}
              disabled={saving}
            />
            {rules.level !== undefined && (
              <Button
                label={t("explore:pins.remove")}
                accessibilityLabel={t("explore:pins.removeName", { name: label })}
                disabled={saving || rules.removeDisabled}
                onPress={() => {
                  const next = removeInterest(selected, ids, category.id);
                  setSelected(next.interests);
                  setIds(next.pins);
                }}
              />
            )}
          </View>
        );
      })}
    </Sheet>
  );
}
