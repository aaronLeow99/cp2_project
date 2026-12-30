// Dev-only gallery of tokens and ui primitives (/dev/ui, registered only when import.meta.env.DEV).
// English only: it is never shipped, so it is not translated. The language switch and the
// Translations table let the owner check zh-CN and ms text (frontend/shared/i18n).
import { localeEntries, localeNames, review, supportedLocales, type Locale } from "@gatherx/i18n";
import { Bell, Download, Layers, LogOut, MoreHorizontal, Play, Plus, Sparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ActivityCard, ActivityCardSkeleton } from "../../../components/common/ActivityCard";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { LEVELS } from "../../../components/common/level-visual";
import { LevelBadge } from "../../../components/common/LevelBadge";
import * as icons from "../../../components/icons/coolicons";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Input, Textarea } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { ListGroup, ListRow } from "../../../components/ui/list-group";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import { PinsDialog } from "../../activities/components/PinsDialog";
import { Separator } from "../../../components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "../../../components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../components/ui/tabs";
import { notify } from "../../../components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../../components/ui/tooltip";
import type { Schemas } from "../../../lib/api";
import { initI18n, useAppTranslation } from "../../../lib/i18n";
import { useOverlay } from "../../../lib/overlay-history";
import { ActivityDetails } from "../../activities/components/ActivityDetails";
import { viewerOf } from "../../activities/hooks/useViewerRole";
import { RsvpPanel } from "../../rsvp/components/RsvpPanel";
import { applyTheme, currentTheme, type ThemePreference } from "../../../lib/theme";

const COLORS = [
  "bg",
  "surface",
  "surface-muted",
  "border",
  "input",
  "text",
  "text-muted",
  "primary",
  "primary-fg",
  "primary-soft",
  "primary-hover",
  "success",
  "warning",
  "danger",
  "danger-hover",
  "teal",
  "violet",
  "level-all",
  "level-beginner",
  "level-intermediate",
  "level-advanced",
  "on-level",
  "sky",
  "sky-star",
  "glass-bg",
  "glass-bg-strong",
  "glass-solid",
  "glass-fill",
  "glass-fill-strong",
  "glass-fill-selected",
  "brand-panel",
  "brand-panel-fg",
  "brand-panel-muted",
  "brand-panel-edge",
  "on-photo",
  "photo-shade",
  "photo-veil",
  "photo-veil-deep",
];
const MOTION = [
  "motion-state",
  "motion-press",
  "motion-page",
  "motion-popover",
  "motion-toast",
  "motion-dialog",
  "motion-dialog-exit",
  "motion-progress",
  "motion-card",
  "motion-heatmap",
  "motion-join",
  "motion-photo",
  "ease-enter",
  "ease-exit",
];
const COVERS = ["slate"];
/** Flat fields behind the glass samples, so the blur has something to show. */
const BACKDROP = ["surface-muted", "text", "input", "teal"];
/** The type roles (ui-spec 3.3), each with a line of its own use. */
const TYPE = [
  ["text-display", "8:00 pm"],
  ["text-h1", "Page title"],
  ["text-h2", "Section title"],
  ["text-h3", "Card title"],
  ["text-body", "Default text"],
  ["text-label", "Form label"],
  ["text-meta", "Fri 25 Dec · Bangsar · RM 12"],
  ["text-small", "Caption, 5 min ago"],
  ["text-count", "12"],
] as const;

// Sample cards: free and paid, open and full (T-W2.03 owner request).
const CARD_SAMPLES = (
  [
    ["sports", "trophy", "5v5 friendly, Kelana Jaya", 800, 8, 10, 0],
    ["sports", "trophy", "Doubles night, intermediate", 1200, 8, 8, 2],
    ["tabletop-games", "dice", "Catan and Avalon at SS15", 0, 5, 8, 0],
    ["outdoor-adventure", "mountain", "Bukit Gasing sunrise hike", 0, 12, 12, 0],
    ["tabletop-games", "dice", "Need one more for a four", 0, 3, 4, 0],
    ["food-drink", "utensils", "Nasi lemak breakfast walk", 1000, 4, 12, 0],
    ["sports", "trophy", "Half-court three-on-three", 500, 6, 6, 4],
    ["music-performance", "music-notes", "Friday night karaoke, Cheras", 2550, 7, 10, 0],
  ] as const
).map(([code, icon, title, fee, confirmed, max, waiting], index) => {
  const category: Schemas["CategoryView"] = {
    id: `sample-category-${index}`,
    code,
    name: code,
    icon,
    is_pilot: code === "sports" || code === "tabletop-games",
    is_outdoor: code === "outdoor-adventure",
    asks_level: code !== "food-drink",
    sort_order: index,
  };
  const activity: Schemas["ActivityView"] = {
    asks_level: category.asks_level,
    id: `sample-activity-${index}`,
    public_slug: `Sample0${index}xy`.slice(0, 10),
    organiser_id: "fixture-1",
    organiser_name: "Mei Ling",
    organiser_hidden: false,
    visibility: "public",
    payment_note: null,
    viewer: null,
    category_id: category.id,
    title,
    description: "",
    starts_at: `2026-12-${12 + index}T12:00:00Z`,
    ends_at: `2026-12-${12 + index}T14:00:00Z`,
    min_players: 2,
    max_players: max,
    waitlist_capacity: 4,
    fee_minor_units: fee,
    currency: "MYR",
    level: (["all_levels", "intermediate", "beginner", "advanced"] as const)[index % 4],
    status: "published",
    version: 1,
    cancelled_at: null,
    confirmed_count: confirmed,
    waitlist_count: waiting,
    venue: {
      id: "fixture-200",
      name: "Sample venue",
      area_id: "fixture-300",
      address: null,
      latitude: 3.1,
      longitude: 101.6,
      location_precision: "area",
      maps_url: null,
    },
  };
  return { activity, category };
});

const LEVEL_NAMES = Object.keys(LEVELS) as (keyof typeof LEVELS)[];

/** A host's photo can be anything. These are drawn here, so none is downloaded (ui-spec 12). */
const drawn = (shapes: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="white"/>${shapes}</svg>`)}`;
const PHOTOS = {
  "Very bright": drawn(""),
  "Very dark": drawn('<rect width="1600" height="900" fill="black"/>'),
  "Very busy": drawn(
    '<filter id="noise"><feTurbulence baseFrequency=".015 .03" numOctaves="4"/></filter><rect width="1600" height="900" filter="url(#noise)"/>',
  ),
  "Cannot be shown": "data:image/webp;base64,",
};
const PHOTO_SAMPLES = Object.entries(PHOTOS).map(([title, cover_url], index) => ({
  ...CARD_SAMPLES[index],
  activity: { ...CARD_SAMPLES[index].activity, id: `photo-${index}`, title, cover_url },
}));

function CardSamples({
  theme,
  samples = CARD_SAMPLES,
}: {
  theme: "light" | "dark";
  samples?: typeof CARD_SAMPLES;
}) {
  return (
    <div
      className={`${theme} flex flex-col gap-4 rounded-md border border-border bg-bg p-4 text-text`}
    >
      <h3 className="text-h3">{theme}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
        {samples.map(({ activity, category }) => (
          <ActivityCard
            key={activity.id}
            activity={activity}
            category={category}
            areaName="Cheras"
          />
        ))}
      </div>
    </div>
  );
}

// The category editor with sample preferences kept in memory.
function PinsSample() {
  const editor = useOverlay();
  const [pinned, setPinned] = useState(CARD_SAMPLES.slice(0, 3).map(({ category }) => category.id));
  const [interests, setInterests] = useState(() =>
    // Two categories are left out, so their "Add" button shows.
    CARD_SAMPLES.slice(0, 6).map(({ category }) => ({ category_id: category.id })),
  );
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={opener} variant="outline" onClick={() => editor.show()}>
        <Plus aria-hidden="true" /> Open pins dialog
      </Button>
      <PinsDialog
        overlay={editor}
        categories={CARD_SAMPLES.map(({ category }) => category)}
        pinned={pinned}
        interests={interests}
        onSave={async (selection) => {
          setPinned(selection.pins);
          setInterests(selection.interests);
        }}
        returnFocus={() => opener.current?.focus()}
      />
    </>
  );
}

// The activity page with a fixed clock, so "ended" and "started" do not depend on today.
const PAGE_NOW = new Date("2026-12-10T00:00:00Z");
const PAGE_BASE = CARD_SAMPLES[1];
const PAGE_ADDRESS = "Dewan Komuniti SS2, Jalan SS 2/24, 47300 Petaling Jaya, Selangor";
type Viewer = Schemas["ActivityViewer"];
const SAMPLE_RSVP = (status: Schemas["ViewerRsvp"]["status"], until: string | null = null) => ({
  id: "sample-rsvp",
  status,
  version: 1,
  queued_at: "2026-12-09T02:00:00Z",
  offer_expires_at: until,
  level: "intermediate" as const,
});
// The offer runs against the real clock (its countdown ticks), so it ends 90 minutes from load.
const OFFER_UNTIL = new Date(Date.now() + 90 * 60_000).toISOString();
const PAGE_SAMPLES: [string, Partial<Schemas["ActivityView"]>, Viewer, boolean][] = [
  [
    "Member",
    {},
    { role: "member", actions: ["leave"], join_blocked: null, rsvp: SAMPLE_RSVP("confirmed") },
    true,
  ],
  [
    "Visitor",
    { cover_url: PHOTOS["Very bright"] },
    { role: "visitor", actions: ["join"], join_blocked: null, rsvp: null },
    false,
  ],
  [
    "Unverified",
    {},
    { role: "visitor", actions: [], join_blocked: "email_not_verified", rsvp: null },
    false,
  ],
  [
    "Level",
    {},
    { role: "visitor", actions: ["join"], join_blocked: null, rsvp: null, last_level: "beginner" },
    false,
  ],
  [
    "Host",
    { min_players: 8, cover_url: PHOTOS["Very busy"] },
    { role: "host", actions: ["manage"], join_blocked: null, rsvp: SAMPLE_RSVP("confirmed") },
    true,
  ],
  [
    "Offered",
    {},
    {
      role: "offered",
      actions: ["accept_offer", "decline_offer"],
      join_blocked: null,
      rsvp: SAMPLE_RSVP("offered", OFFER_UNTIL),
    },
    true,
  ],
  [
    "Waitlist",
    { confirmed_count: 8, waitlist_count: 2 },
    { role: "visitor", actions: ["join_waitlist"], join_blocked: null, rsvp: null },
    false,
  ],
  [
    "Waitlisted",
    { confirmed_count: 8, waitlist_count: 3 },
    {
      role: "waitlisted",
      actions: ["leave"],
      join_blocked: null,
      rsvp: { ...SAMPLE_RSVP("waitlisted"), position: 3 },
    },
    false,
  ],
  [
    "Full",
    { confirmed_count: 8, waitlist_count: 4 },
    { role: "visitor", actions: [], join_blocked: "full", rsvp: null },
    false,
  ],
  [
    "Cancelled",
    { status: "cancelled" },
    { role: "member", actions: [], join_blocked: null, rsvp: SAMPLE_RSVP("confirmed") },
    false,
  ],
  [
    "Ended",
    { status: "completed" },
    { role: "member", actions: [], join_blocked: null, rsvp: SAMPLE_RSVP("confirmed") },
    true,
  ],
];

function PageSamples() {
  return (
    <Tabs defaultValue="Member">
      <TabsList aria-label="Activity page examples" className="flex w-full overflow-x-auto">
        {PAGE_SAMPLES.map(([name]) => (
          <TabsTrigger key={name} value={name} className="shrink-0">
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {PAGE_SAMPLES.map(([name, overrides, viewer, member]) => {
        const activity: Schemas["ActivityView"] = {
          ...PAGE_BASE.activity,
          title: "Doubles night for intermediate players, all welcome",
          description: "Shuttles provided.\nBring indoor shoes and water.",
          organiser_name: "Nurul Aisyah binti Abdul Rahman",
          ...overrides,
          viewer,
          venue: {
            ...PAGE_BASE.activity.venue,
            address: member ? PAGE_ADDRESS : null,
            location_precision: member ? "exact" : "area",
            maps_url: member ? "https://www.google.com/maps/search/?api=1&query=SS2" : null,
          },
        };
        return (
          <TabsContent key={name} value={name} className="mt-6">
            <ActivityDetails
              activity={activity}
              category={PAGE_BASE.category}
              area="Selangor · Petaling Jaya"
              now={PAGE_NOW}
              joined={viewer.role === "host" || viewer.role === "member"}
              footer={
                <RsvpPanel
                  activity={activity}
                  viewer={viewerOf(activity)}
                  now={PAGE_NOW}
                  asksLevel={PAGE_BASE.category.asks_level}
                  attribution={{ source: "other" }}
                />
              }
            />
          </TabsContent>
        );
      })}
    </Tabs>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `ui-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-h2">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Reads each token's computed value inside its own theme container. */
function useTokenValues(names: string[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    if (!ref.current) return;
    const style = getComputedStyle(ref.current);
    setValues(
      Object.fromEntries(names.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])),
    );
  }, [names]);
  return { ref, values };
}

const ALL_TOKENS = [
  ...COLORS,
  ...COVERS.flatMap((key) => [`cover-${key}-bg`, `cover-${key}-fg`]),
  ...MOTION,
];

/** Glass over busy content, its dense variant and the shadows (ui-spec 3.2). */
function Materials() {
  const { ref, values } = useTokenValues(MOTION);
  return (
    <div ref={ref} className="flex flex-col gap-4">
      <div className="relative grid min-h-56 grid-cols-4 overflow-hidden rounded-lg">
        {BACKDROP.map((name) => (
          <div key={name} style={{ background: `var(--${name})` }} />
        ))}
        <div className="absolute inset-0 flex flex-wrap items-center justify-center gap-4 p-6">
          <div className="glass flex w-56 flex-col gap-1 rounded-lg p-4 shadow-float">
            <strong>glass</strong>
            <span className="text-body">Navigation, bottom bar</span>
          </div>
          <div className="glass-strong flex w-56 flex-col gap-1 rounded-lg p-4 shadow-overlay">
            <strong>glass-strong</strong>
            <span className="text-body text-text-muted">Menus, dialogs, sheets, toasts</span>
          </div>
          <div className="flex w-56 flex-col gap-1 rounded-lg bg-brand-panel p-4 text-brand-panel-fg">
            <strong>brand-panel</strong>
            <span className="text-body text-brand-panel-muted">Sign-in brand area</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="rounded-full bg-surface px-4 py-2 shadow-control">shadow-control</div>
        <div className="rounded-lg bg-surface px-4 py-2 shadow-float">shadow-float</div>
        <div className="rounded-lg bg-surface px-4 py-2 shadow-overlay">shadow-overlay</div>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2 text-body">
        {MOTION.map((name) => (
          <li key={name}>
            <code>--{name}</code> <code className="text-text-muted">{values[name]}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Palette({ theme }: { theme: "light" | "dark" }) {
  const { ref, values } = useTokenValues(ALL_TOKENS);
  return (
    <div
      ref={ref}
      className={`${theme} flex flex-col gap-4 rounded-md border border-border bg-bg p-4 text-text`}
    >
      <h3 className="text-h3">{theme}</h3>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {COLORS.map((name) => (
          <li key={name} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-10 shrink-0 rounded-xs border border-border"
              style={{ background: `var(--${name})` }}
            />
            <span className="flex flex-col">
              <code className="text-bodyall">--{name}</code>
              <code className="text-bodyall text-text-muted">{values[name]}</code>
            </span>
          </li>
        ))}
      </ul>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {COVERS.map((key) => (
          <li
            key={key}
            className="flex flex-col gap-1 rounded-sm p-3"
            style={{ background: `var(--cover-${key}-bg)`, color: `var(--cover-${key}-fg)` }}
          >
            <span className="font-semibold">cover-{key}</span>
            <code className="text-bodyall">
              bg {values[`cover-${key}-bg`]} / fg {values[`cover-${key}-fg`]}
            </code>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** ListGroup and ListRow (docs/design/refs/sample/glass-list.png): link, button and disabled rows. */
function ListDemo() {
  const [presses, setPresses] = useState(0);
  return (
    <div className="grid max-w-md gap-4">
      <ListGroup aria-label="List group example">
        <ListRow asChild icon={Download} label="Link row (to /)" value="2.4 GB" chevron>
          <Link to="/" />
        </ListRow>
        <ListRow
          icon={Sparkles}
          label="Button row"
          value={`${presses} pressed`}
          onClick={() => setPresses((count) => count + 1)}
        />
        <ListRow icon={Layers} label="Disabled row" value="Coming soon" chevron disabled />
        <ListRow
          icon={Play}
          label="A long label wraps onto a second line instead of being cut off at the edge"
          value="English"
          chevron
        />
      </ListGroup>
      <ListGroup aria-label="Action example">
        <ListRow icon={LogOut} label="Action row without chevron" />
      </ListGroup>
    </div>
  );
}

/** Every key with its text in the active language; keys awaiting review are marked. */
function Translations() {
  const { i18n } = useAppTranslation();
  const locale = i18n.language as Locale;
  const pending = new Set(review[locale] ?? []);
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-left text-body">
        <thead className="bg-surface-muted">
          <tr>
            <th scope="col" className="p-2">
              Key
            </th>
            <th scope="col" className="p-2">
              Text ({localeNames[locale]})
            </th>
            <th scope="col" className="p-2">
              Review
            </th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(localeEntries(locale)).map(([key, text]) => (
            <tr key={key} className="border-t border-border">
              <td className="p-2">
                <code className="text-bodyall">{key}</code>
              </td>
              <td className="p-2" lang={locale}>
                {text}
              </td>
              <td className="p-2">
                {pending.has(key) && <Badge variant="warning">pending</Badge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UiGallery() {
  const { i18n } = useAppTranslation();
  const [theme, setTheme] = useState<ThemePreference>("system");
  const [shown, setShown] = useState(currentTheme);
  function choose(next: ThemePreference) {
    applyTheme(next);
    setTheme(next);
    setShown(currentTheme());
  }

  return (
    <TooltipProvider>
      <main className="mx-auto flex max-w-[1200px] flex-col gap-10 bg-bg p-6 text-text">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-h1">GatherX UI</h1>
            <p className="text-body text-text-muted">
              Dev only. Tokens: src/styles/tokens.css. Colour values are proposals until confirmed.
            </p>
          </div>
          <div role="group" aria-label="Language" className="flex gap-2">
            {supportedLocales.map((option) => (
              <Button
                key={option}
                variant={i18n.language === option ? "primary" : "outline"}
                size="sm"
                lang={option}
                aria-pressed={i18n.language === option}
                onClick={() => initI18n(option)}
              >
                {localeNames[option]}
              </Button>
            ))}
          </div>
          <div role="group" aria-label="Theme" className="flex gap-2">
            {(["system", "light", "dark"] as const).map((option) => (
              <Button
                key={option}
                variant={theme === option ? "primary" : "outline"}
                size="sm"
                aria-pressed={theme === option}
                onClick={() => choose(option)}
              >
                {option}
              </Button>
            ))}
          </div>
        </header>
        <p className="text-body text-text-muted" aria-live="polite">
          Showing the {shown} theme.
        </p>

        <Section title="Palette">
          <div className="grid gap-4 lg:grid-cols-2">
            <Palette theme="light" />
            <Palette theme="dark" />
          </div>
        </Section>

        <Section title="Materials and motion">
          <Materials />
        </Section>

        <Section title="Translations">
          <Translations />
        </Section>

        <Section title="Type and radius">
          <ul className="flex flex-col gap-1">
            {TYPE.map(([role, sample]) => (
              <li key={role} className={role}>
                {sample} <span lang="zh">一起玩</span> ({role})
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            {(
              [
                "rounded-xs",
                "rounded-sm",
                "rounded-md",
                "rounded-lg",
                "rounded-xl",
                "rounded-full",
              ] as const
            ).map((radius) => (
              <div
                key={radius}
                className={`${radius} flex size-20 items-center justify-center border border-border bg-surface text-small`}
              >
                {radius}
              </div>
            ))}
          </div>
        </Section>

        <Section title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="link">Link</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" variant="outline" aria-label="Add">
              <Plus />
            </Button>
            <Button disabled>Disabled</Button>
            <Button loading>Saving</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {(["primary", "secondary", "outline", "ghost", "danger"] as const).map((variant) => (
              <Button key={variant} variant={variant} size="sm" aria-busy aria-disabled>
                {variant}, pending
              </Button>
            ))}
            <Button size="icon" variant="outline" aria-label="Pending icon button" aria-busy>
              <Plus />
            </Button>
          </div>
        </Section>

        <Section title="Fields">
          <div className="grid max-w-md gap-3">
            <Label htmlFor="ui-name">Activity name</Label>
            <Input id="ui-name" placeholder="Friday futsal" />
            <Label htmlFor="ui-invalid">Invalid field</Label>
            <Input id="ui-invalid" aria-invalid="true" defaultValue="x" aria-describedby="ui-err" />
            <p id="ui-err" className="text-body text-danger">
              Name must be 3 to 80 characters.
            </p>
            <Label htmlFor="ui-disabled">Disabled field</Label>
            <Input id="ui-disabled" disabled defaultValue="Read only" />
            <Label htmlFor="ui-text">Description</Label>
            <Textarea id="ui-text" placeholder="What to bring" />
          </div>
        </Section>

        <Section title="List group">
          <ListDemo />
        </Section>

        <Section title="Badges, card">
          <div className="flex flex-wrap gap-2">
            <Badge>Neutral</Badge>
            <Badge variant="primary">Free</Badge>
            <Badge variant="success">Confirmed</Badge>
            <Badge variant="warning">Waitlist</Badge>
            <Badge variant="danger">Cancelled</Badge>
            <Badge variant="count">3</Badge>
            <Badge variant="count-quiet">3</Badge>
            <span className="flex gap-2 rounded-full bg-glass-fill-selected px-2 py-1">
              <Badge variant="count">3</Badge>
              <Badge variant="count-quiet" className="border-text-muted text-text">
                3
              </Badge>
            </span>
          </div>
          <Card className="max-w-sm">
            <CardHeader>
              <CardTitle>Friday futsal</CardTitle>
              <CardDescription>Bangsar · 8:00 pm</CardDescription>
            </CardHeader>
            <CardContent>6/8 players</CardContent>
            <CardFooter>
              <Button size="sm">Join</Button>
            </CardFooter>
          </Card>
          <Separator />
        </Section>

        <Section title="Waiting">
          <p className="text-body text-text-muted">
            Nothing for 300 ms, then the skeleton with one faint light; after 10 s a sentence and
            Try again (ui-spec 9.3). With reduced motion it is a still grey.
          </p>
          <div className="grid gap-6 lg:grid-cols-2">
            <Waiting>
              <div className="grid grid-cols-2 gap-4">
                <ActivityCardSkeleton />
                <ActivityCardSkeleton />
              </div>
            </Waiting>
            <Waiting>
              <SkeletonRows />
            </Waiting>
          </div>
        </Section>

        <Section title="Level badges and icons">
          <div className="flex flex-wrap gap-2">
            {LEVEL_NAMES.map((level) => (
              <LevelBadge key={level} level={level} />
            ))}
          </div>
          <div className="flex flex-wrap gap-3 [&_svg]:size-6">
            {Object.entries(icons).map(([name, Icon]) => (
              <Icon key={name} aria-hidden="true" />
            ))}
          </div>
        </Section>

        <Section title="Activity card">
          <p className="text-body text-text-muted">
            Free and paid, open and full, at every level. The gold is the activity's level and
            nothing else; hover, focus and press light the edge teal to violet (ui-spec 7.2, 3.7).
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <CardSamples theme="light" />
            <CardSamples theme="dark" />
          </div>
          <p className="text-body text-text-muted">
            With a host's photo: very bright, very dark, very busy, and one that cannot be shown,
            which leaves the star cluster.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <CardSamples theme="light" samples={PHOTO_SAMPLES} />
            <CardSamples theme="dark" samples={PHOTO_SAMPLES} />
          </div>
        </Section>

        <Section title="Activity page">
          <p className="text-body text-text-muted">
            One example per viewer and state. Only members and the host see the address and the Maps
            link (INV-20). The visitor's activity has an all-white photo and the host's a busy one.
            Switch the language above to check zh-CN and ms.
          </p>
          <PageSamples />
        </Section>

        <Section title="Explore pins">
          <p className="text-body text-text-muted">
            Pick 1 to 3 and order them with Move up and Move down. Switch the language above to
            check zh-CN and ms.
          </p>
          <div>
            <PinsSample />
          </div>
        </Section>

        <Section title="Toasts">
          {/* Success is role="status", error role="alert"; focus stays on the button. */}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              onClick={() => notify("success", "You're in. See you there.")}
            >
              Show success toast
            </Button>
            <Button
              variant="outline"
              onClick={() => notify("error", "This activity just filled up.")}
            >
              Show error toast
            </Button>
          </div>
        </Section>

        <Section title="Overlays">
          <div className="flex flex-wrap gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Open dialog</Button>
              </DialogTrigger>
              <DialogContent closeLabel="Close">
                <DialogHeader>
                  <DialogTitle>Leave activity?</DialogTitle>
                  <DialogDescription>Your seat goes to the waitlist.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="outline">Stay</Button>
                  <Button variant="danger">Leave</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline">Open sheet</Button>
              </SheetTrigger>
              <SheetContent closeLabel="Close">
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>Side sheet from the right.</SheetDescription>
              </SheetContent>
            </Sheet>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline">Bottom sheet</Button>
              </SheetTrigger>
              <SheetContent side="bottom" closeLabel="Close">
                <SheetTitle>Share</SheetTitle>
                <SheetDescription>Bottom sheet used on mobile.</SheetDescription>
              </SheetContent>
            </Sheet>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline">Popover</Button>
              </PopoverTrigger>
              <PopoverContent>Popover content</PopoverContent>
            </Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Notifications">
                  <Bell />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Notifications</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Activity</DropdownMenuLabel>
                <DropdownMenuItem>Edit</DropdownMenuItem>
                <DropdownMenuItem disabled>Duplicate</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive>Cancel activity</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </Section>

        <Section title="Tabs">
          <Tabs defaultValue="upcoming">
            <TabsList aria-label="Activities">
              <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
              <TabsTrigger value="past">Past</TabsTrigger>
              <TabsTrigger value="hosting" disabled>
                Hosting
              </TabsTrigger>
            </TabsList>
            <TabsContent value="upcoming">Upcoming activities</TabsContent>
            <TabsContent value="past">Past activities</TabsContent>
          </Tabs>
        </Section>
      </main>
    </TooltipProvider>
  );
}
