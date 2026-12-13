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
