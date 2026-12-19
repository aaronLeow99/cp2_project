import { gearLabel, gearListIssue, type GearInput, type GearKind } from "../../../lib/schemas";
import { useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";

export function AddGear({
  items,
  onAdd,
  disabled,
}: {
  items: readonly GearInput[];
  onAdd: (item: GearInput) => void | Promise<unknown>;
  disabled?: boolean;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<GearKind>("personal");
  const [message, setMessage] = useState<TranslationKey>();

  async function add() {
    const parsed = gearLabel.safeParse(label);
    if (!parsed.success) {
      setMessage("activity:gear.required");
      return;
    }
    const item = { label: parsed.data, kind };
    const issue = gearListIssue([...items, item]);
    setMessage(issue);
    if (issue) return;
    try {
      await onAdd(item);
      setLabel("");
    } catch {
      // The caller shows errors returned by the current server state.
    }
  }

  return (
    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor={id + "-name"}>{t("activity:gear.name")}</Label>
        <Input
          id={id + "-name"}
          value={label}
          disabled={disabled}
          onChange={(event) => {
            setLabel(event.target.value);
            setMessage(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void add();
            }
          }}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={id + "-type"}>{t("activity:gear.type")}</Label>
        <select
          id={id + "-type"}
          value={kind}
          disabled={disabled}
          className="h-12 rounded-full border border-input bg-surface px-4 text-text md:h-11"
          onChange={(event) => {
            setKind(event.target.value === "shared" ? "shared" : "personal");
            setMessage(undefined);
          }}
        >
          <option value="personal">{t("activity:gear.personal")}</option>
          <option value="shared">{t("activity:gear.shared")}</option>
        </select>
      </div>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => void add()}>
        {t("activity:gear.add")}
      </Button>
      {message && (
        <p role="alert" className="text-sm text-danger sm:col-span-3">
          {t(message)}
        </p>
      )}
    </div>
  );
}

export function CreateGear({
  items,
  onChange,
  disabled,
}: {
  items: readonly GearInput[];
  onChange: (items: GearInput[]) => void;
  disabled: boolean;
}) {
  const { t } = useAppTranslation();
  const heading = useId();
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5"
    >
      <div className="space-y-1">
        <h2 id={heading} className="font-display text-xl font-semibold">
          {t("activity:gear.title")}
        </h2>
        <p className="text-sm text-text-muted">{t("activity:gear.intro")}</p>
      </div>
      {items.length > 0 && (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.label} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 wrap-anywhere">{item.label}</span>
              <div className="flex items-center gap-2">
                <span className="text-sm text-text-muted">{t(`activity:gear.${item.kind}`)}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => onChange(items.filter((entry) => entry !== item))}
                >
                  {t("activity:gear.draftRemove")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <AddGear items={items} disabled={disabled} onAdd={(item) => onChange([...items, item])} />
    </section>
  );
}
