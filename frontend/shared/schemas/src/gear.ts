import { z } from "zod";
import { schemaMessages as m } from "./messages";

export const GEAR_LIMITS = { total: 30, shared: 20, label: 60 } as const;
export const gearKind = z.enum(["personal", "shared"]);
export type GearKind = z.infer<typeof gearKind>;

export const gearLabel = z.string().trim().refine(
  (label) => label.length > 0 && [...label].length <= GEAR_LIMITS.label &&
    ![...label].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
  m.gearLabel,
);

export const gearItem = z.object({ kind: gearKind, label: gearLabel });
export type GearInput = z.infer<typeof gearItem>;

export function gearListIssue(items: readonly GearInput[]) {
  if (items.length > GEAR_LIMITS.total ||
      items.filter((item) => item.kind === "shared").length > GEAR_LIMITS.shared) return m.gearLimit;
  if (new Set(items.map((item) => item.label.trim().toLowerCase())).size !== items.length)
    return m.gearDuplicate;
}

export const gearInputs = z.array(gearItem).superRefine((items, ctx) => {
  const message = gearListIssue(items);
  if (message) ctx.addIssue({ code: "custom", message });
});
