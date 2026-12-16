# GatherX UI specification

Visual language for every GatherX screen. Owner's specification (2026-12-10), stored in English
with the owner's changes marked *owner change*. Read this before any UI work
(`frontend/web/AGENTS.md`). Stack, structure and rules: `docs/architecture/web_architecture.md`.
Layout and information structure follow `docs/design/refs/sample/LAYOUT.md` (approved sample).

References in `docs/design/refs/`:

| Reference | Take from it |
|---|---|
| Apple Liquid Glass | Layering; floating controls |
| X | Light floating layers |
| Telegram | Clear, compact actions |
| shadcn/ui | Component structure and interaction (our existing component base) |

The references show visual relationships only. Content, features, permissions and flows follow
GatherX's own requirements.

## 1. Before building

Each task names the pages or routes in scope (`docs/plans/web-roadmap.md`).

1. Read the project instructions, `package.json`, routes, theme, global styles, UI components and
   the features involved.
2. Check the real structure and roles of `frontend/web`, `frontend/mobile` and `frontend/shared`.
3. Keep the current stack, component library, styling, icon set and dependency management.
4. Reuse or extend an existing component with the same job before adding one.
5. Component names and folders follow the repo; names below are examples of a role.

## 2. Design goals

- A white or light content canvas, near-black text, light grey translucent floating layers,
  circular and pill controls, thin edges, soft small shadows, instant feedback and continuous,
  restrained motion.
- Apple Liquid Glass for layering and interaction, X for the light floating layers, Telegram for
  clear, compact actions.
- Glass is for floating navigation, toolbars, menus, popovers and input areas. Content (activity
  text, tables, member information) stays solid and stable. Inside a glass menu, rows show state
  with a light fill.

## 3. UI responsibilities

1. **Design tokens**: colour, type, spacing, sizes, radius, material, shadow and motion in one
   place. Components of a kind take their values from the same tokens.
2. **Base components** (for example Button, IconButton, Input, Badge, Avatar, GlassSurface): one
   look, size set, interaction states and accessibility. They take data and callbacks as props.
3. **Composite components** (for example SearchField, FormField, DropdownMenu, Dialog): shared
   behaviour, positioning, focus and state changes, built on the project's existing interaction
   primitives.
4. **Feature components** (for example ActivityCard, ActivityFilters, RSVPPanel, ParticipantList):
   GatherX content and actions. API calls, permissions and state transitions live in the feature;
   a Button never carries RSVP rules.
5. **Layout**: navigation, content area, side rails, responsiveness, safe areas.
6. **Page or screen**: composes layout and feature components into the full experience of a route.

These are boundaries of responsibility. They do not require going through every layer each time,
nor reorganising existing folders to match.

## 4. Visual starting values

Suggestions for GatherX; small adjustments for the references, the brand and real content are
allowed with a stated reason.

Colour:

- *Owner change (D-14, replaces the starting values below):* monochrome, black, white and
  off-white. Light: off-white page, white cards and glass, black primary buttons with white text;
  dark mode reverses it. No accent colour; the status colours (success, warning, danger) stay.
  Category covers are low-saturation tints. The brand mark is the text wordmark "GatherX" only
  (no icon, never translated). Values live in `frontend/web/src/styles/tokens.css`.
- Starting values (superseded by D-14): page background `#FFFFFF`; primary text `#111417`;
  secondary text `#667078`; accent: the existing brand colour; web menu glass background
  `rgba(235, 235, 235, 0.83)`.

Geometry:

- Spacing steps 4 / 8 / 12 / 16 / 24 / 32 / 48.
- Common control height: 48 on phones, 40 to 44 on desktop.
- Pill radius follows the height.
- Large floating layers: radius 28 to 32 on phones, 16 to 24 on desktop.
- Icon to label gap 8 to 12; menu to trigger distance 8.
- Long text and large type grow the component naturally.

Material:

- Web backdrop blur from 20px; backdrop saturation from 145%.
- Edges: a low-opacity thin outline and a light highlight.
- Small buttons: a light shadow. Menus: a near-edge shadow plus a soft outer shadow.
- Foreground text and icons stay crisp.
- Web floating-layer shadow, starting value:

  ```
  inset 0 1px 0 rgba(255, 255, 255, 0.8),
  0 2px 6px rgba(0, 0, 0, 0.06),
  0 12px 28px rgba(0, 0, 0, 0.10)
  ```

- *Owner change:* where `backdrop-filter` is unsupported, or the user prefers reduced
  transparency, glass falls back to a solid background.

## 5. Motion

Reuse the project's existing animation support. Fixed durations:

| Event | Duration | Easing |
|---|---|---|
| Hover | 120ms | enter |
| Press feedback | 80ms | enter |
| Release | 160ms | enter |
| Menu enter | 220ms | `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| Menu exit | 140ms | `cubic-bezier(0.4, 0, 1, 1)` |

- Menu enter may scale 0.94 to 1 with a slight 8px offset; the scale origin follows the trigger's
  position.
- *Owner change:* no spring animation. There is no approved animation library, so every motion
  uses the fixed durations above.
- One driver per animated property. Motion survives closing mid-animation, reopening and quick
  toggling.
- Respect the system's reduced-motion preference.

## 6. Across platforms

- Web and mobile share colour semantics, base scales and visual intent; each uses components and
  materials suited to its platform.
- Web sizes are CSS px. Native sizes, blur strength and motion parameters follow the platform
  library's definitions.
- The web supports mouse, keyboard and touch.
- *Owner change:* the app checks touch targets, system safe areas and keyboard avoidance **in A1;
  `frontend/mobile` is frozen now**.
- Layout follows each platform's existing feature responsibilities.

## 7. Building and acceptance

1. Identify the shared components the pages in scope use.
2. Calibrate the theme, base components and key floating layers on a real page.
3. Then cover the rest of the pages in scope.
4. Check layouts with GatherX's real content lengths and business states.

Check:

- Default, hover, pressed, focus, disabled and loading states.
- Menus: open, close, quick reversal and positioning at screen edges.
- Web: arrow keys, Esc, focus return.
- Input areas stay usable when the on-screen keyboard appears.
- Long titles and labels, empty data, loading and error states.
- Still clear with reduced transparency or without blur.
- Business behaviour and permission checks stay correct.

*Owner change:* plan first; implement after approval. Then run the checks and fix what they find.

## 8. Delivery notes

After the work, state briefly:

- Which tokens and shared components changed.
- Which pages reuse the changes.
- Phone and desktop adaptations.
- Which behaviours were verified.
- What could not be verified in this environment.

With screenshot capability, include representative page and interaction-state screenshots.

## Prototype reference: refined-mono (Dec 2026)

Reference: `docs/design/refs/GatherX_Refined_mono.html` (open in a browser). Use it for layout,
interaction and copy tone only. Do not port its code. If it conflicts with PLAN.md, an ADR, an
invariant or the rules below, those win.

### Design language
- Type: Inter (400, 500, 600, 700), self-hosted with @fontsource and split by unicode-range, so a
  page downloads only the subsets its text uses. Chinese uses the system CJK font, with no web
  font: PingFang SC (iOS, macOS), Noto Sans CJK SC (Android, Linux), Microsoft YaHei (Windows).
  Stack: "Inter", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", ui-sans-serif,
  system-ui. Space Grotesk (500, 700; `font-display`) only for the GatherX wordmark, page and
  section headings, card and dialog titles, the category name on the activity card cover and the
  day in the For You date badge.
  Scale: body 14, small 12, label 13, h3 17, h2 22, h1 32 (27 on phone). Headings in Space
  Grotesk use 500 or 700 (the places above); headings set in Inter use 600. Heading
  letter-spacing -0.02em to -0.04em, set by screenshot (the prototype's -0.04em was tuned for
  Inter and is too tight on Space Grotesk). Inputs 16 px on phone.
- Numbers: `font-variant-numeric: tabular-nums` for time, counts and price. Never a monospace font.
- Shape: cards 19-22 px radius, dialogs 26-28, pills fully round. Controls min 40 px, 44 px on touch.
- Glass only on floating layers (search bar, popovers, composer, phone bar, toasts). Content surfaces
  are solid. Respect reduced transparency.
- Motion: ease cubic-bezier(.2,.8,.2,1). Page enter 240 ms (5 px rise + fade), popover 220 ms
  (scale .96 to 1), dialog 260 ms, toast 250 ms, press scale(.975), card hover lift 3 px and cover
  scale(1.035) on pointer devices only. All off under reduced motion. CSS and Radix data-state only.
- Icons: one set, 1.75 stroke, round caps and joins. No hand-drawn icons.
- States: every list has an empty state with one action; pending buttons show a spinner and block
  double submit; errors use a toast with role="alert"; race losses say the next step.
- Keyboard: focus returns to the trigger after a dialog, Esc closes popovers first, arrow keys move
  through menus, aria-current on nav, aria-pressed on toggles, Ctrl/Cmd+K focuses search.
- Copy: short, warm, plain. Malay strings need a native check.

### Screen patterns
- Activity card: category badge on cover, date and start time, title (max 2 lines), area (never the
  address), `6/8` and price. No participant avatars.
- Activity page footer, one state at a time: not joined, full (waitlist), waitlisted (position),
  offered (reserved until), member (open chat), closed, cancelled (host's reason).
- Leave and cancel: confirm dialog listing consequences. A host must transfer or cancel; cancel needs
  a reason shown to members.
- Create: numbered sections (idea; time and place; spots and fee), shared-gear toggle, sticky live
  preview on desktop, local draft autosave, review dialog before publish, focus the first invalid field.
  Capacity includes the host. Region from the regions module; venue name and address, no coordinates.
- Chat: list / room / drawer on desktop, list then room with Back on phone. Header card with date,
  time, venue, price. Poll card (single or multi, anonymous, host ends). Composer with a + menu,
  Enter sends, Shift+Enter new line, keyboard-safe on phone. Waitlisted activities appear locked.
  Drawer: Overview (plan, notifications, members with Host badge) and Gear (private checklist;
  shared items with one claimant each, INV-28).
- Calendar: Monday-first month grid plus agenda, Today button, .ics per event, venue time zone.
- Notifications: All / Unread / Activities / Chats / Reminders, archive, mark all read.
- History: month groups, filters, "Host again" makes a new draft with a new date and no guests.
- Profile: own view and public preview; public view hides history, stats and upcoming plans by default.
- Badges: medal grid, locked and unlocked, tap shows the rule. Rules from ADR 0011 only.

### Never
- Orange or any accent picker; glass blur slider (D-14).
- A centre circular Create button on the phone bar.
- Photos as covers or login art.
- Address, meeting details, participant names or avatars shown to non-members (INV-20). Share copies
  only the /a/:slug link.
- Categories outside the repo's 12; countries or currencies outside the regions module.
- Calling an unranked list "For you".
- A public attendance rate or any badge based on no-shows.
- Self-reported arrival counting as attendance (INV-26).
- Chat image upload, 2FA or device-session screens, a host dashboard in Settings.
- No permission logic in components. Until T-W3.02, one hook only; after T-W3.02, use the API's role
  and allowed actions.
