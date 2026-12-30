# GatherX UI Specification

Version 2.9, 2026-12-30: everything in this file is built except where a rule says so; the "not built" tags are gone, and the card menu is web only. Version 2.8, 2026-12-29: the photo on Create on the web (7.2, 11). Version 2.7, 2026-12-28: on the web Back closes every window before it leaves the page, and a window with unsaved input asks first (6.1). Version 2.6, 2026-12-27: the activity photo on the web (3.2, 7.2): the original can be up to 20 MB, and the browser cuts it and makes it at most 1600×900 before it is sent. Version 2.5, 2026-12-24: 3.7 lists which main buttons have the aurora, sign-in and first setup included, and which buttons have none. Version 2.4, 2026-12-24: the aurora is the hover, focus and press light and no longer part of the sky, gold shows a level in four places only, the look is built in four PRs in a new order (D-44), and one capitalisation rule for English menus. Version 2.3, 2026-12-24: the look is built in five PRs (D-43, [plan](../plans/u1.md)), the code names of the tokens, the Inter wordmark and the dark sign-in panel in both themes. Version 2.2, 2026-12-24: the interaction decisions of D-39 (the activity panel, Home, Explore, the browse region, menus, sharing, Edit profile, Settings, waiting states), ADR 0027 and ADR 0028. Version 2.1, 2026-12-22: the "Observatory" look chosen in the owner's design rounds (D-32), on top of version 2.0 and its PR 2 corrections. Replaces every earlier version of `docs/design/ui-spec.md`.
Applies to the React web app (`frontend/web`) and the Expo Android app (`frontend/mobile`).
Chinese terms in brackets match the owner's own vocabulary.

## 0. How to use this file

### 0.1 Reading guide

| You are about to | Read |
|---|---|
| Change a colour, size, radius, shadow or duration | 3 |
| Add the star field, a photo or a gold level mark | 3.1, 3.10, 7.2 |
| Use the aurora (hover, focus and press light) | 3.7 |
| Build or change a button, input or other control | 4, 5 |
| Build or change a dialog, menu, sheet, toast or search | 4, 6, 9 |
| Build or change an activity, chat, poll or gear component | 7, 11 |
| Build or change a page or navigation | 8, 11 |
| Add motion or a gesture | 3.7, 9 |
| Finish any UI task | 13 |

### 0.2 Rule words

- **MUST**: required now. A PR that breaks it is not done.
- **WHEN**: required only if the component or gesture exists. Do not build something just to satisfy the rule.
- **NO**: out of scope. Do not build it, install it or prepare for it.
- **[P]**: a proposed starting value that nobody has tested on real screens yet. Use it, and report if it feels wrong.
- **Approved, not built**: decided, not in the code yet. Nothing has this tag today; use it for a new decision, and remove it when it is built.

### 0.3 Precedence

1. Security, privacy and research invariants (INV-xx) and accepted ADRs
2. Decisions in `PLAN.md` (D-xx)
3. This file
4. `docs/design/refs/LAYOUT.md` for page structure (Web and Android parts)
5. Historical reference `docs/design/refs/GatherX_Refined_mono.html` (removed from the working tree after commit `b979115`; inspect via `git show b979115:docs/design/refs/GatherX_Refined_mono.html`) for layout, interaction and copy tone only. Never port its code. Its monochrome look is replaced by this file.

If two sources disagree, stop and ask the owner. Do not pick one silently.

For a visual or interaction question this file does not answer, consult these in order, on their official sites:

1. Apple Human Interface Guidelines (developer.apple.com/design/human-interface-guidelines)
2. shadcn/ui (ui.shadcn.com)
3. Material Design 3 (m3.material.io), for Android behaviour and measurements

A reference never overrides a product rule (INV-xx, ADRs, D-xx, sections 2, 7, 8 and 12 of this file) or the structure in `LAYOUT.md`. The look serves the product rules, never the other way round. Do not use Apple's Figma files or design libraries, SF Pro or SF Symbols (D-32).

### 0.4 Working rules

- Inspect the existing component before writing a new one. Improve it in place. Never keep two implementations of the same control.
- Plan first, wait for approval, then implement. This file is not blanket approval to change web code. Each web change still needs an approved plan.
- No new dependency without approval.
- The web app is the baseline. The Android app matches its behaviour, wording and look, using native mechanisms.
- Preserve working business logic. UI work does not change API calls, permissions or transactions.

### 0.5 Style references

| Reference | Take from it | Do not take |
|---|---|---|
| Apple HIG | Hierarchy, materials and Liquid Glass layering, sidebars, sheets with a grabber, one prominent action per view | Glass in the content layer, SF Pro, SF Symbols, Apple's Figma kits |
| shadcn/ui | Component structure, variants, naming | Its default theme |
| Material 3 | Android navigation bar, bottom sheet, focus indicator and target sizes | Its colour system and dynamic colour |
| X | Layout density, left navigation, light overlays | Branding |
| Telegram | Grouped lists, compact chat, fast actions | Colours |

The look is "Observatory": a real, quiet universe, like a photograph from an observatory. Dark theme is pure black and neutral grey with no blue. Light theme is an astronomical negative: an off-white page with black stars (the sign-in brand panel stays dark, 3.10). Colour is rare and has a job: gold shows an activity's level, teal and violet mark a few interactive and chart elements (3.1), and together they are the aurora: the light that says "you are touching this" (3.7). The wordmark is the text "GatherX", never translated, with no logo mark in the UI. The Android launcher and splash icon are the only exception.

---

## 1. Architecture: six layers plus services

```
L5  Application Shell      routing, navigation, responsive layout, overlay host
L4  Feature and Screen     a complete user task; fetches data, owns state
L3  Domain Components      know what an activity, poll, message or gear item is
L2  Composite Components   reusable interactions: dialog, menu, sheet, search
L1  UI Primitives          one control: button, input, avatar, switch
L0  Design Foundation      tokens only: colour, type, space, radius, motion
-----------------------------------------------------------------------------
Services   API client, auth, TanStack Query cache, WebSocket, storage, validators
```

L0 to L5 are code layers. M0 to M5 in section 3.2 are materials. They are unrelated numbering.

### 1.1 Dependency rules (MUST)

| Layer | May import | Must not |
|---|---|---|
| L0 | nothing | import components |
| L1 | L0 | know any business word such as activity or RSVP |
| L2 | L0, L1 | know any business word, call the API |
| L3 | L0 to L2, shared domain types | fetch, mutate, navigate, decide permissions |
| L4 | L0 to L3, services | import another feature's internal files |
| L5 | L0 to L4, services | contain business rules |
| Services | other services | import any UI layer |

- L3 receives data and allowed actions through props and reports intent through callbacks (`onJoin`, `onVote`). L4 performs the action.
- Permissions come from the API response (viewer state and allowed actions). The UI never computes them.
- A new component goes in the lowest layer that can hold it without breaking the table.

### 1.2 Where files live

Do not reorganise the repository and do not create a `packages/` folder. Shared code already lives in `frontend/shared`.

| Layer | Web (existing structure) | Android |
|---|---|---|
| L0 | `src/styles/tokens.css` | `src/l0-foundations/` |
| L1, L2 | `src/components/ui/` | `src/l1-controls/`, `src/l2-compositions/` |
| L3 | `src/features/<feature>/components/`; `src/components/common/` if used by several features | `src/l3-components/` |
| L4 | `src/features/<feature>/`, `src/routes/` | `src/l4-features/` |
| L5 | `src/app/` | `src/l5-shell/` and the Expo routes in `src/app/` |
| Services | `src/lib/`, `features/*/api.ts`, `frontend/shared/{api-client,i18n,schemas}` | same shared packages plus native adapters |

The Android folders above are merged on `main` (since A1.03, #87). If a path above does not match the repository, use the real path and correct this table in the same PR.

Enforcement: Android uses the ESLint layer rule from A1.03. On web, add an equivalent import rule on the existing folders. Do not move web files only to match layer names.

### 1.3 Shared or separate

| Share across web and Android | Implement per platform |
|---|---|
| Token names and values, domain types, zod schemas, API client, i18n, pure state functions, formatters | Button, Dialog, Sheet, menus, gestures, blur, focus handling, navigation |

Same name, same variants, same states, same copy on both platforms. Never force one JSX implementation to serve both.

---

## 2. Settled choices

These points conflicted between earlier documents. This table is the answer.

| Topic | Decision |
|---|---|
| Colour roles | No brand accent (D-32). Neutral black and grey carry the interface. Gold marks an activity's level and nothing else. Teal and violet only for the sidebar selection line, the focus ring, links, unread dots, charts and the aurora (3.7, D-44). Primary is `#0B0B0C` in light theme and `#F5F3EE` in dark theme (3.1). |
| Icons | coolicons Duotone for navigation and categories, lucide for small utility icons (3.5, D-32). |
| Photos | The only photos are the optional photos hosts add to their activities (D-32, ADR 0031; built on the web's Manage and Create pages, on Android's Edit (A1.19) and Create (A1.20) pages and wherever an activity shows). Everything else, including the star field, is generated by the app. |
| Web breakpoints | Keep 768 and 1280 px. The prototype's 760 and 1100 px, 218 px sidebar and 82 px rail are reference only. |
| Phone bottom bar, web | Home (renamed from For You in #102/#109), Explore, Create, Chat, Notifications. The Notifications item is labelled "Alerts" on the bar; its accessible name and the page title stay "Notifications". |
| Bottom bar, Android | Home, Explore, Create, Notifications, Chat. The Notifications item is labelled "Alerts" on the bar; its accessible name and the screen title stay "Notifications". |
| Calendar | In the sidebar on desktop, in the avatar menu or drawer on phone. Not in the bottom bar. |
| Create | Sidebar: "Create activity" as an outline button under the navigation list. Icon rail and both bottom bars: a normal item. Never a raised or circular centre button. Every page has at most one filled primary button. |
| Motion | The moments and timings in 3.7. Page enter stays 180 ms. |
| Spring motion | Android gesture-driven components only. Web uses timed easing, with no animation library. |
| Categories | 12 top-level categories (section 7.3). No subtypes. |
| Accounts | One user type. "Host" is a relation to one activity, never an account role. |
| Achievement badges | Removed. `Badge` in this file means a small text label only. |
| Admin UI | None. |
| Opening an activity | From a list, a card opens the activity panel (7.2), not the full page. The full page is for a direct link, a refresh, editing and managing. On Android the panel is a sheet |
| Region | One browse region for Home and Explore, chosen at the top right and kept on the server (ADR 0027). No region at sign-up and none inside Explore. Built (#97 backend, #106/#109 web, #110 Android) |
| Sharing | The share button copies the link and shows "Link copied". No share sheet, WhatsApp or More. Built on Android (#90) and on the web: the activity panel and card menu (#101/#109), then the full activity page and the chat details panel |
| Context menu | Web only: right-click, or long press on touch, with `@radix-ui/react-context-menu`. Every item in it is also reachable elsewhere; the App has no such menu |

---

## 3. L0 Design Foundation

`tokens.css` is the web implementation of this section. Android uses the same names. Changing a token changes the whole product, so components never contain raw colours, durations, shadows or z-index values.

### 3.1 Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#F4F4F2` | `#000000` | Page background |
| `surface` | `#FFFFFF` | `#0D0D0E` | Cards, forms, body content, the card info area |
| `surface-soft` | `#E9E9E6` | `#19191B` | Raised areas inside a surface, input fill, secondary button |
| `ink` | `#0B0B0C` | `#F5F3EE` | Main text and icons |
| `muted` | `#5A5955` | `#A9A7A2` | Secondary text |
| `border` | `#CBCAC6` | `#343437` | Dividers and card edges (decorative) |
| `border-control` | `#7F7D78` | `#74726D` | Outline that is the only sign of a control, such as an empty checkbox or an outline button |
| `primary` | `#0B0B0C` | `#F5F3EE` | Filled primary button, own chat bubble |
| `on-primary` | `#FFFFFF` | `#000000` | Text on primary |
| `teal` | `#0B6E69` | `#6FE3D6` | Focus ring, links, unread dot, sidebar selection line (start), radar line, charts, the aurora (start) |
| `violet` | `#6A3FD6` | `#B9A3FF` | Sidebar selection line (end), radar fill at low opacity, the aurora (end) |
| `success` | `#2E6B12` | `#8FD96F` | Confirmed, saved |
| `warning` | `#A03C00` | `#FF9A5C` | Waiting, deadline close |
| `danger` | `#B3263A` | `#FF8A8A` | Errors, destructive actions |
| `focus` | `teal` | `teal` | Focus ring |

The code keeps its own colour names (D-43). `tokens.css` and the App's `tokens.ts` use the right column:

| Name here | Name in the code |
|---|---|
| `canvas` | `bg` |
| `surface-soft` | `surface-muted` (`primary-soft` has the same value) |
| `ink` | `text` |
| `muted` | `text-muted` |
| `border-control` | `input` |
| `on-primary` | `primary-fg` |
| `focus` | `teal`, through the `ring` colour |
| all others | the same name |

`primary-hover` and `danger-hover` are the 8% state layer (4.3) saved as solid colours.

Level gold, the same in both themes. It shows an activity's level and nothing else:

| Token | Value | Level |
|---|---|---|
| `level-all` | `#F3E7C4` | All levels |
| `level-beginner` | `#FFE98A` | Beginner |
| `level-intermediate` | `#FFCB2E` | Intermediate |
| `level-advanced` | `#F59E0B` | Advanced |
| `on-level` | `#171100` | Text and icons on gold |

Gold appears in exactly four places, always in the activity's own level colour: the level tag (7.2), the 2 px line under the photo banner, the star dust in the card's info area (at most 6% opacity), and the placeholder when there is no photo (owner, 2026-12-24, D-44). Never on hover, buttons, navigation, warnings or status.

Notes:

- Measured contrast, design round 4 (rendered pixels): text at least 7.30:1 in dark and 5.01:1 in light; `border-control` 3.65:1 and 3.38:1; primary labels 18.94:1 and 19.67:1; the focus ring against `canvas` 13.63:1 and 5.53:1; `on-level` on the four golds 15.26, 15.47, 12.39 and 8.76:1.
- All levels and Beginner cannot be told apart by colour with tritanopia or achromatopsia (OKLab difference 1.6 and 0.5). The level name and the dots carry the meaning, so they are always shown.
- The category cover colour pairs (`--cover-*` tokens) are retired: a cover is the host's photo or the generated placeholder (7.2). PR 5 dropped `categories.cover_color_key` (owner, 2026-12-23); cards, the panel and the activity page use one of the two. The public share page shows the photo when there is one, above its title on the neutral `cover-slate` pair (`surface-soft` with `ink`). The other pairs are removed.
- `brand-panel`, `qr-bg` and `qr-fg` stay as they are.
- Status colours appear only for status, with an icon and text. They never decorate and never sit on gold or on a photo.
- Text on a danger button is white in light theme and `#000000` in dark theme.
- Text on a photo is `#FFFFFF` (`on-photo`) on a black gradient (`photo-veil`, 7.2).

Contrast (MUST): normal text 4.5:1, large text and meaningful icons 3:1, control outlines 3:1, decorative borders 1.3:1. All text and border pairs above meet this on `canvas`, `surface` and `surface-soft`. Under a state layer two do not, so use `ink` instead: `muted` text on a selected `surface-soft` (4.40:1 in light theme) and a `border-control` outline on hover and press (down to 2.55:1). Keep the existing contrast and border regression tests and extend them to any new pair, including `on-level` on each gold. The neutrality test covers the neutral tokens, `canvas` to `on-primary`: OKLab chroma at most 0.01, at most 0.0055 towards blue, and a pure black dark `canvas`. `teal`, `violet`, the status and the level tokens are excluded from it by name.

Colour format: hex is the source. OKLCH may be used to derive a new shade, but the result is still saved as one named token.

### 3.2 Materials

| Level | Name | Used for | Recipe |
|---|---|---|---|
| M0 | Canvas | Page background | `canvas`, solid |
| M1 | Solid surface | Activity cards, body text, chat messages, forms | `surface`, solid, 1 px `border` |
| M2 | Frosted glass | Sidebar, rail, top bar, search bar, sticky tabs | `surface` at 72% opacity, blur 20 to 24 px, saturation 120%, a 1 px edge of white at 6% in dark or black at 8% in light [P] |
| M3 | Liquid glass | Bottom bar, floating pills, chat composer | M2 plus 1 px inner top highlight and `shadow-2` |
| M4 | Elevated | Menu, popover, dialog, sheet, toast | `surface` at 92% opacity, blur 20 px, `shadow-3` |
| M5 | Scrim | Behind modals | black at 40% light, 60% dark [P] |
| M2p | Glass on a photo | Controls on a photo: back, share, close | M2 with `surface` at 48% opacity [P]; over a photo, a black layer at 35% (`photo-shade`) under the control. The web does not measure how bright a photo is, so it adds the layer to every photo and never to the placeholder. Built on the web: the activity panel's close button (#101/#109) and Copy link on the activity page's cover. Android does the same (A1.19): the activity sheet's close button, and Back and Copy link on the cover; solid `surface` before Android 12, which cannot blur |

In the code: M2 and M3 are the `glass` utility (M3 with `shadow-float`), M4 is `glass-strong` with `shadow-overlay`.

Rules (MUST):

- Glass is for navigation and controls only. Content a person reads for more than a glance is on M1. Never put glass under message text, forms or activity details.
- Text on a photo still sits on the black gradient (7.2), not on M2p. M2p is only for controls (D-39).
- On M2 and M3, text uses `ink`, except sidebar and rail items in their normal state, which use `muted` over the solid `canvas` behind them (8.1). On M4, `muted` is allowed.
- Status-coloured text is not used on glass. Use an icon plus `ink` text.
- Never place glass on glass. A menu opened from a glass bar uses M4 and is rendered through a portal.
- Fall back to solid `surface` when blur is unsupported, when `prefers-reduced-transparency` is set, or when frame rate suffers.
- No user control for blur strength or colour.

Web inner highlight: `inset 0 1px 0 rgb(255 255 255 / 0.6)` light, `/ 0.08` dark [P].

Android blur (Expo SDK 57):

- Wrap the scrolling content in one `BlurTargetView` and pass its ref to `BlurView` through `blurTarget`. Without this there is no blur on Android.
- Use `blurMethod="dimezisBlurViewSdk31Plus"`. It blurs on Android 12 and later and uses no blur on older versions, where the solid fallback applies.
- Share one `BlurTargetView` where possible. At most two blurred surfaces on screen: sticky tabs and bottom bar.
- Rounded blur needs `overflow: "hidden"` on the blur view.

### 3.3 Typography

- Family: Inter (SIL Open Font License), self-hosted. Never SF Pro. Chinese falls back to `"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui`. No Chinese web font. Android uses the bundled Inter if A1 already includes it, otherwise the system font.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 44 / 48, phone 36 / 40 | 600 | The activity title on the detail page and the time in Your next activity. Nothing else |
| `h1` | 32 / 38, phone 27 / 34 | 600 | Page title; below 1024 px also an activity title longer than 40 characters |
| `h2` | 22 / 28 | 600 | Section title, dialog title |
| `h3` | 17 / 24 | 600 | Card title |
| `body` | 14 / 21, phone 16 / 24 | 400 | Default text. Desktop 14 / 21; phone web and Android 16 / 24 |
| `label` | 14 / 20 | 500, buttons 600 | Buttons, form labels |
| `meta` | 13 / 18, phone 14 / 20 | 400 | Card info: date and time, area, price, seats |
| `small` | 12 / 16 | 400 | Timestamps, captions |
| `count` | 11 / 16 | 600 | Numeric badges only (unread counts). Never for words |

- The wordmark is Inter 600, like every other heavy text. There is no second typeface: Space Grotesk was removed in look PR 3 (#95, D-43).
- The heaviest weight is 600. Do not use 650 or 700.
- Line heights are [P]. Chinese text may need up to 1.6.
- Letter spacing: `-0.04em` for `display`, `h1` and `h2` in Latin text only, 0 for Chinese and for body sizes.
- Phone inputs use 16 px so iOS browsers do not zoom.
- Times, counts and prices use tabular numbers. Never a monospace font.
- Web sizes are in `rem`. Android respects the system font scale. Layouts must hold at 200% on web and at 1.3 on Android without lost actions.
- Titles clamp at 2 lines, except the activity title on the detail page, which is always shown in full. A long word in any title wraps (`overflow-wrap: anywhere`) and never runs past its container or the cover. Buttons never truncate in any of the three languages; let them wrap or grow.

### 3.4 Space, size and shape

Spacing: `4, 8, 12, 16, 20, 24, 32, 48, 64`. Nothing in between, except 1 px borders and optical fixes of up to 2 px with a comment.

| Radius token | Value | Use |
|---|---|---|
| `radius-xs` | 8 | Small items inside a control |
| `radius-sm` | 12 | Thumbnails, menu rows |
| `radius-md` | 16 | Compact cards, inputs with several lines |
| `radius-lg` | 20 | Activity cards, list groups, menus |
| `radius-xl` | 28 | Dialogs, sheets |
| `radius-full` | 9999 | Pills, buttons, single-line inputs, avatars |

The names and values are the same in `tokens.css`, the web classes (`rounded-xs` to `rounded-xl`) and the App.

- Concentric corners (同心圆角): inner radius = outer radius minus padding, never below 8. A 20 px card with 8 px padding holds a 12 px image. This computed value is allowed.
- Continuous corners (连续圆角): use `borderCurve: "continuous"` only where the platform supports it. Do not add a library.

| Control size | Web pointer | Touch web | Android |
|---|---|---|---|
| Minimum target | 40 px | 44 px | 48 dp |
| Icon button visual size | 36 to 40 px | 40 px with expanded hit area | 40 dp with `hitSlop` |

### 3.5 Icons

- Navigation and categories: coolicons Duotone (MIT, by Kryston Schwarze), without the Brands category. A line layer in the current colour plus a tone layer of the same colour at 20%. Used at 24 in navigation and 20 in category labels, never below 20.
- Small utility icons (search, chevrons, close, calendar, users and similar): `lucide-react` on web and `lucide-react-native` on Android, the installed versions. Stroke 1.75, round caps and joins. Sizes 16 inline and 20 in controls.
- The coolicons SVGs are copied into the repository as local icon components with the MIT notice next to them (`frontend/web/src/components/icons/`, look PR 2). Installing a coolicons package instead needs approval.
- Never SF Symbols, Apple's Figma kits, hand-drawn icons or emoji as icons.
- Icon-only buttons need an accessible name.
- Optical alignment (光学对齐): centre by eye where geometry looks wrong, for example a play or send icon, at most 2 px.

### 3.6 Elevation

Shadows are neutral and soft [P]. In dark theme, a lighter surface and a border carry the elevation; dark shadows are 0.5 and 0.7 opacity instead of the light values.

| Token | Name in the code | Light value | Dark opacity |
|---|---|---|---|
| `shadow-1` | `shadow-control` | `0 1px 2px rgb(0 0 0 / 0.05)` | 0.5 |
| `shadow-2` | `shadow-float` | `0 4px 16px rgb(0 0 0 / 0.08)` | 0.5 |
| `shadow-3` | `shadow-overlay` | `0 12px 40px rgb(0 0 0 / 0.16)` | 0.7 |

| Z token | Value | Use |
|---|---|---|
| `z.base` | 0 | Canvas |
| `z.content` | 10 | Raised content inside a page |
| `z.sticky` | 100 | Sticky header and tabs |
| `z.navigation` | 200 | Sidebar, bottom bar |
| `z.popover` | 300 | Menu, dropdown, popover, tooltip |
| `z.scrim` | 400 | Modal backdrop |
| `z.modal` | 410 | Dialog, sheet, modal drawer |
| `z.toast` | 500 | Global toast |

- Overlays render through a portal (Radix on web, native modal or portal host on Android).
- A menu opened inside a dialog belongs to that dialog's overlay context. Do not raise global numbers to fix it.
- Blur, transform and opacity create a new stacking context. Check this first when a layer hides wrongly.

### 3.7 Motion

| Token | Value | Use |
|---|---|---|
| `ease.enter` | `cubic-bezier(0.2, 0, 0, 1)` | Everything that enters or responds |
| `ease.exit` | `cubic-bezier(0.4, 0, 1, 1)` | Everything that leaves |
| `motion.state` | 150 ms | Hover and selected state layers, colour change |
| `motion.press` | 100 ms | Press feedback |
| `motion.page-enter` | 180 ms | Fade plus 5 px rise |
| `motion.popover-enter` | 220 ms | Scale 0.96 to 1 from the trigger |
| `motion.toast` | 250 ms | Toast enter |
| `motion.dialog-enter` | 320 ms | Every dialog and bottom sheet enters (owner, 2026-12-22) |
| `motion.dialog-exit` | 200 ms | Every dialog and bottom sheet leaves |
| `motion.progress` | 280 ms | Capacity bar, poll bars |
| `spring.gesture` | mass 1, stiffness 360, damping 34 | Android only: drawer, sheet, swipe release [P] |

| Moment | What moves | Time |
|---|---|---|
| Card enter | Fade in and rise 12 px; 40 ms stagger; only the first 6 cards of a list | 320 ms |
| Card hover | Lift 4 px, and the edge lights teal to violet with the light's centre following the mouse (the aurora, below); no gold and no sweep (D-39, D-44) | 200 ms in and out |
| Card press | Scale 0.975, and the whole edge lights at once | 100 ms; the light fades out in 200 ms |
| Open activity | The card grows into the activity panel (centred on desktop, rising from the bottom on a phone), then one white light sweep (not gold, D-44) crosses it once; crossfade where that is unsupported. Opening the full page from a link keeps the cover growth | 400 ms; sweep 600 ms; fallback 200 ms |
| Waiting | A skeleton in the shape of the content on a grey base, with one faint starlight sweep repeating across it; a pending button shows a small twinkling star and keeps its size (built on web in #95); a photo shows its star dust base, then fades in (built on both). | sweep 1.6 s [P]; photo fade 200 ms |
| Level panel | Android: the sheet slides up from the bottom. Web: the dialog fades in with a slight scale (0.96 to 1) | in 320 ms, out 200 ms |
| Join success | A ring converges on the button, lights once, then "You're in" | 700 ms, once |
| Heatmap first appearance | Cells light up column by column | 400 ms in total |
| Background star field | A very slow pan, one round trip of at least 120 s (3.10) | Home and sign-in only |
| Sidebar selection | The selection line slides to the new item | 250 ms |
| Sidebar hover | State layer, text and icon to `ink`, a faint aurora from the left and a 4 px dot fade in | 150 ms |

The aurora (极光, owner, 2026-12-24, D-44) is a light from `teal` to `violet` that means "you are touching this". Each theme uses its own teal and violet.

| Where | Hover | Keyboard focus | Press (also touch) |
|---|---|---|---|
| Activity card | A soft light around the edge, strongest at the mouse | The whole edge, still, with the focus ring kept | The whole edge |
| Sidebar and rail items | A very faint light from the left | Same | Same |
| Create activity in the sidebar, main buttons (list below) | A thin ring just outside the edge and a small glow | The glow; the focus ring is the edge | Ring and glow |

- Main buttons with the aurora (owner, 2026-12-24): every filled primary button (5), on a page, in a dialog or in a form. That includes sign-in, sign-up, forgot and reset password, verify email and the first setup.
- Buttons without it: the chat send button, danger, secondary, ghost and link buttons, outline buttons other than Create activity in the sidebar, any disabled button, and Retry on the plain `/status` service page.
- Never on lists, form fields or chat messages, and never in the star field.
- It stays outside a card: the picture and the text are never under it.
- Each light is drawn once; only its `opacity` and `transform` change. It follows the mouse at most once per frame, without a React render, and not for touch or a pen.
- A press lights at once, without a fade in, so a quick tap shows it too. Then it fades out. A card never stays lit after a touch, also on a laptop with a touch screen.
- Reduced motion: no lift and no following; a still edge fades in over 100 ms.
- High contrast mode (forced colours) removes the light. The card keeps a 1 px border and the open page its line.

- Animate `transform` and `opacity` only. Progress bars use `scaleX`. Never animate blur, width, height or top.
- Exits are faster than entries. Nothing loops except a waiting indicator (the skeleton sweep and the button star) and the background star field. The star field stops while the page is hidden.
- Data is shown as soon as it arrives; no animation is waited for before showing it.
- Buttons and links stay usable during every animation; an animation never blocks input.
- Web uses CSS, Radix `data-state`, the Web Animations API and the View Transitions API (with the crossfade fallback). No animation library.
- Android uses the same timings with the installed Reanimated. There is no hover on Android; the pressed state replaces it.
- Reduced motion (减少动效): every animation becomes a fade of 100 ms; the star field does not move; nothing lifts, scales or slides; skeletons are a still grey with no sweep, and a pending button shows a still star. State must still be clear.

### 3.8 Interaction tokens

| Token | Web | Android | Meaning |
|---|---|---|---|
| `touch.slop` | 8 px [P] | gesture handler default | Movement allowed before a tap becomes a drag (触摸容差) |
| `drag.hysteresis` | enter 8, leave 4 px [P] | same | Separate start and cancel limits so a drag does not flicker (滞回) |
| `press.long` | the browser's long press, for the context menu on touch, web only | platform default | Long press opens the context menu (D-39) |
| `hover.open` | 400 ms [P] | none | Tooltip delay |
| `hover.close` | 100 ms [P] | none | Prevents accidental close |
| `search.debounce` | 250 ms [P] | 250 ms | Search request delay |
| `spinner.delay` | 300 ms | 300 ms | Show nothing for a wait shorter than this; after it, the skeleton or the button star appears (D-39) |
| `spinner.min` | 300 ms [P] | 300 ms | Only for a small mark beside content that is already on screen, such as a background refresh, so it does not flash. It never holds content back: when the data arrives a skeleton is replaced at once, and a button shows its result at once (D-39) |
| `wait.slow` | about 10 s [P] | same | After this, a waiting area adds one sentence and "Try again" (D-39) |
| `toast.default` | 4 s [P] | 4 s | Normal message |
| `toast.undo` | 6 s [P] | 6 s | Message with Undo |
| `sheet.dismiss` | 40% of height or a fast downward swipe [P], WHEN draggable | 40% of height or 800 dp/s [P] | Close threshold |

### 3.9 Responsive layout

| Width | Web layout | Navigation |
|---|---|---|
| below 768 px | One column | Top bar, bottom bar, avatar drawer |
| 768 to 1279 px | One or two columns (Home: below) | Icon rail, 80 px |
| 1280 px and up | Main plus optional right rail | Sidebar, 264 px |

| Layout token | Value |
|---|---|
| Content maximum | 1200 px |
| Create page maximum | 1090 px |
| Chat list | about 230 px |
| Chat details panel | 312 px |
| Card grid | `repeat(auto-fill, minmax(220px, 1fr))`, gap 20; two columns on phone. Home: three columns from 1280 px, two columns from 768 to 1279 px |

- Home right rail: from 1024 px it stays on the right; from 768 to 1023 px its content moves above the card list.
- Activity detail: two columns from 1024 px (cover and content on the left, the info card with Join on the right). Below 1024 px one column: the cover, then the info card (time, place, seats and Join), then the description and the rest. On the phone (below 768 px) the sticky action bar stays as well.
- Use container queries (容器查询) when a component appears in both wide and narrow places, such as `ActivityCard`. Use breakpoints for page layout.
- Density: one density only. No density setting.
- Safe areas: top bar, bottom bar, composer and sticky action bars respect insets on both platforms. Fixed bars never cover the last item of a list.
- No horizontal page scroll at 375 px in any language.

### 3.10 Star field

The star field is drawn by the app from a fixed seed. No photo of the sky is used.

- Most stars are tiny and dim, a few are bright. They are spread unevenly and are denser along one Milky Way band, with a faint diffuse glow and darker lanes in it.
- Star colour is only a faint cool white, white or warm yellow. Only the brightest one or two stars have thin cross spikes. No five-point stars and no field of identical white dots.
- Home: in dark theme on `canvas` black; in light theme the same field in greyscale and inverted, black stars on `canvas`.
- Sign-in brand panel: dark with white stars in both themes, never inverted (owner, 2026-12-24, D-43).
- No aurora and no other colour in the sky (owner, 2026-12-24, D-44; the aurora is the hover light, 3.7).
- Where: the top of Home and the sign-in brand panel. Behind the cards and body text the page is plain `canvas`.
- Text never sits on bare stars: it sits on its own surface or glass, or the field is masked to plain `canvas` under it.
- It is drawn once (canvas or SVG) and only moved with `transform`; never redrawn per frame. It pans slowly (3.7; built as 180 s for a round trip), stops while the page is hidden and is still under reduced motion.

---

## 4. Component contract

### 4.1 Before building

Every new or changed shared component states these points in its PR, one line each. Do not create a separate document per component.

1. Purpose and layer
2. Anatomy (parts)
3. Variants and sizes
4. Tokens used
5. Visual states
6. Interaction: pointer, touch, keyboard
7. Accessibility: role, name, focus
8. Motion and reduced motion
9. Responsive behaviour
10. Failure and recovery
11. Acceptance test

### 4.2 Visual states (MUST for every interactive control)

| State | Look | Behaviour |
|---|---|---|
| Default | Base tokens | |
| Hover | State layer 8% (4.3); activity cards, sidebar items and the main buttons also get the aurora (3.7) | Pointer devices only |
| Pressed | Scale 0.975 and state layer 10% (sidebar items 0.98) | Within 100 ms of input |
| Focused | 2 px `focus` ring, 2 px offset; 4 px offset on activity cards, so the ring sits on the background and never on the photo or gold | `:focus-visible` on web |
| Pending | Small twinkling star (3.7, built on web in #95), shown after `spinner.delay`; label stays, width does not change | Blocks a second submit, `aria-busy` |
| Disabled | 38% opacity | Not focusable unless the reason must be read; the reason is visible nearby |
| Success | Icon plus text | Only after the server confirms |
| Error | `danger` icon plus text | Says what happened and what to do next |

`Success` and `Error` are used when the control itself reports a result. Otherwise use inline text or a toast.

### 4.3 State layers

A state is shown by an overlay over the control's own fill: white in dark theme, black in light theme. Hover 8%, focused and pressed 10%, selected 12%. It fades in over `motion.state`. Text does not move or glow; the aurora (3.7) is behind or around the control, never on its text. A selected item that also needs a mark uses an icon, a check or the sidebar line, never colour alone. On a filled primary button the overlay uses the `on-primary` colour. In the code the three layers are `glass-fill`, `glass-fill-strong` and `glass-fill-selected`. Text on a selected layer and the outline of a hovered or pressed control use `ink` (3.1).

---

## 5. L1 UI Primitives

Primitives know how to look pending or disabled. They do not know why.

| Group | Components |
|---|---|
| Action | Button, IconButton, Link |
| Input | Input, TextArea, Checkbox, Radio, Switch |
| Display | Text, Heading, Icon, Avatar, Badge, Separator |
| Feedback | Spinner, Skeleton, Progress, StatusIndicator |
| Container | Surface, GlassSurface |

Build only what a screen needs. `Slider`, `Box`, `Stack` and `Inline` are not needed: use Tailwind classes on web and `View` styles on Android.

| Component | Specification |
|---|---|
| Button | Variants: primary (filled `primary`), secondary (`surface-soft`), outline (`border-control` outline), ghost, danger, link. Sizes: 40 px default, 48 px for the main action on phone. Pill shape. At most one filled primary button per page. The fill is never teal and never gold; the primary button has the aurora ring, also in forms and on the sign-in pages; the chat send button has none (3.7). |
| IconButton | Same states as Button. Accessible name required. Tooltip on web. |
| Link | Underlined in running text. Navigation uses a link, actions use a button. |
| Input, TextArea | Visible label, not only a placeholder. Help text below, error replaces help text and is linked with `aria-describedby`. |
| Checkbox, Radio | `border-control` outline, `primary` fill, check mark. Whole row is clickable. |
| Switch | Applies at once. If saving fails, it returns to the old value and shows an error beside it. In a form with a Save or Publish button it is one of the fields and is saved with them: the waitlist, "I'm joining" and Teams on Create and in the edit form. |
| Avatar | Image or initials. Sizes 24, 32, 40, 80. Decorative when the name is next to it. |
| Badge | Short neutral label: Free, Host, unread count (a number in `on-primary` on `primary`; in a muted chat an outlined number in `muted`, or in `ink` on the selected row). Not an achievement. The level uses LevelBadge (7.2). |
| Skeleton | Matches the final layout so nothing shifts. |
| Progress | Always paired with text, for example `6/8`. |
| StatusIndicator | Icon plus text. Never a coloured dot alone, except an unread dot with an accessible label. |
| GlassSurface | The only place where the M2 to M4 recipes and their fallback are written. |

---

## 6. L2 Composite Components

All gesture, focus and overlay behaviour is solved here once. Features never write their own.

| Group | Use now | Do not build unless a task asks |
|---|---|---|
| Overlay | Dialog, Sheet, Drawer, Popover, Tooltip | |
| Menu | DropdownMenu; ContextMenu (web only) | Combobox |
| Navigation | Tabs, SegmentedControl | Breadcrumb, numbered Pagination |
| Form | FormField, Select, DatePicker, time field | |
| Search | SearchField, FilterBar | CommandPalette |
| Data | Card, ListGroup, ListRow | Table, Accordion |
| Feedback | Toast, Banner, EmptyState, ErrorState | |
| Chart | Heatmap, RadarChart (existing SVG versions) | LineChart, DonutChart |
| Media | ImageCropper (existing) | Carousel, ImageViewer, general FilePicker |

"Modal" and "Dialog" are the same component here. Its name is Dialog.

### 6.1 Overlay behaviour (MUST)

| Component | Rules |
|---|---|
| Dialog | Focus moves in, is trapped (焦点陷阱), and returns to the trigger on close (焦点归还). Background does not scroll and scroll does not leak (滚动穿透遏制, `overscroll-behavior: contain`). Esc and Android back close it. With unsaved input, ask before closing. Title and one clear action. |
| Confirm dialog | Lists real consequences. The button names the action ("Leave activity"), never "OK". Danger actions are not focused first. |
| Sheet | Phone version of Dialog for short tasks. Handle, safe area, keyboard aware. Drag down to close on Android and on the phone web (web built in #101/#109), and always a close button too. |
| ContextMenu | Web only. Right-click, or long press on touch. Every item is also reachable elsewhere (a button, the panel or the page). Items that cannot be used are hidden, not disabled; a destructive item is last and still asks to confirm. Keyboard: the context menu key and Shift+F10. |
| Drawer | Android: opens from the left edge, contains avatar, username, profile, history, calendar, settings and sign out. Web phone: opens from the avatar. |
| Popover, DropdownMenu | M4, grows from the trigger, flips to stay on screen. Arrow keys, Home, End, type to select. Esc closes the top layer only. |
| Tooltip | Web pointer and keyboard focus only. Never the only place for needed information. |

One dialog at a time. If a second step is needed, replace the content instead of stacking. A menu or picker inside a dialog is fine. Choosing a level inside the activity panel replaces the panel's content; it never opens a second dialog. The one exception is the question about unsaved input, which lies over the dialog so that nothing typed in it is lost.

**Back on the web.** Back closes the window on top and stays on the page; the next Back leaves the page.

- Every way to close a window (Back, Esc, X, a press outside, Cancel) does the same. While its request runs, a window that waits for the answer stays open.
- A window is in the address when a reload can build it again: Edit profile, the pinned activity types, Filters, the browse region sheet, a narrow chat's details and the Create preview. A reload opens it again, without what was typed. The address never opens a window that cancels, removes, leaves, deletes or publishes something, or one that holds a file or an unsent text; these are closed after a reload.
- With unsaved input every way to close asks "Discard changes?": Edit profile, the pinned activity types, a new poll, renaming gear, and the reason for a changed attendance or a cancelled activity. Back at the question means "Keep editing". The crop dialog and the windows of Create do not ask: a photo is chosen again quickly, and the draft is on the device.
- The offer pop-up opens by itself, so it adds nothing to the history; Back closes it first. The ActivityPanel has an address of its own (7.2).
- Menus and popovers are not windows; Back does not close them first.

### 6.2 Other composites

| Component | Rules |
|---|---|
| ListGroup, ListRow | Telegram-style group: large radius, icon left, label, secondary value and chevron right. Divider starts at the text, not under the icon. Link, button and disabled rows. M4 inside menus and drawers, M1 inside pages such as Settings. |
| SearchField | Icon, input, clear button. Focus with Ctrl/Cmd+K on web. Does not search during IME composition (输入法组合输入). Debounced, old responses are ignored, results keep the previous list while loading. |
| FilterBar | Selected filters visible as removable pills. State is in the URL. "Clear all" when two or more are active. |
| Tabs, SegmentedControl | Arrow keys on web. The selected tab is in the URL when it changes the content. |
| FormField | Label, control, help, error. Validate on blur, then on change after the first error. On submit, focus the first invalid field. |
| DatePicker | Monday first, malformed typing is explained, times shown in the venue time zone. |
| Toast | Bottom centre on phone above the bar, bottom right on desktop. One line, at most one action. Errors use `role="alert"` and stay until dismissed. Identical toasts merge. At most three visible. |
| Banner | For a lasting page condition, such as an unverified email or no connection. |
| EmptyState | One sentence and one action. |
| ErrorState | What failed, Retry, and a way back. |

Interruption gradient (打扰梯度): inline text, then toast, then banner, then dialog. Use the weakest that works. A dialog appears only when the person must decide.

---

## 7. L3 Domain Components

### 7.1 Inventory

| Area | Components |
|---|---|
| Activity | ActivityCard, ActivityPanel (a sheet on Android), ActivityCover, ActivityMeta, ActivityStatus, LevelBadge |
| Membership | JoinCTA, LevelPicker, ParticipantRoster, WaitlistCard, OfferCard |
| Chat | ChatListItem, MessageBubble, SystemMessage, ChatComposer |
| Poll | PollCard, PollOption, PollComposer |
| Gear | GearItem, PrivateGearList, SharedGearList |
| Calendar | EventItem, ScheduleItem, reminder control |
| Notifications | NotificationItem |
| Profile | ProfileHeader, ActivityStats, ActivityHeatmap, CategoryRadar |
| Host | HostCard, AttendanceRow, member actions |
| Create | ActivityPreview, PriceSelector, CapacitySelector |

Removed from the earlier list, do not build: BadgeWall, ReliabilityCard, HostMetrics, PaymentStatus, MemberFeeRow, AttachmentPreview. The host's photo picker for an activity belongs to the activity photo banner task (D-32, ADR 0031): built on the web's Manage and Create pages with `react-easy-crop` 16:9; on Android's Edit (A1.19) and Create (A1.20) pages with `expo-image-picker` 16:9.

### 7.2 Key components

| Component | Specification |
|---|---|
| ActivityCard | Top: a 16:9 photo banner (the host's photo, or the placeholder) with a 2 px line in the level gold along its lower edge. Below: the info area on `surface` (black in dark theme, white in light theme) with the star dust (3.1): category icon and label, with the viewer's own tag (Hosting or Joined, on Explore) in the same row, `date · start`, title (2 lines), area name and price or Free, then the LevelBadge and the seats as text (`6/8 joined`, or "Full · Waitlist"). Never the address, participant names or avatars. The level tag and the viewer's own tag sit in the info area, never on the photo, where they could cover the category icon; on a narrow card the viewer's tag moves to the line below the category. Status is text in `ink` or `muted`, never green or red. The whole card is one link; there is no Join button on it. From a list the link opens the ActivityPanel; opened in a new tab it shows the full page. Hover, press and focus: 3.7 and 4.2. Right-click or long press opens the ContextMenu (6.1). |
| ActivityPanel | A card opened from a list: a Dialog centred on desktop, a Sheet rising from the bottom on a phone (drag down to close, and always a close button). The URL changes to the activity's `/a/:slug`; Back closes the panel and returns to the same list position; a direct link or a refresh shows the full page. Content: photo, LevelBadge, title, date and time, area, price, seats, host, a short description, one main action, Copy link, and View details (the full page). It first shows what the list already has (photo, title, date, area, price); seats, the viewer's place and Join wait for the server (7.4, 9.3). Choosing a level happens inside the panel (6.1). Non-members never see the address (INV-20). |
| ActivityCover | The same photo as the card, on the detail page. Title and date sit on its lower part over a black gradient that is at least 60% black wherever text is; with an all-white test photo the text must still reach 4.5:1. A 2 px level-gold line under it. On the web it is 16:9 and at most 400 px tall, taller only for a long title; nothing but the date, the title and Copy link is on it, and the category, the LevelBadge and the status are right below. On Android it is 16:9 below the status bar and at most 40% of the screen's height, taller only for a long title (A1.19); the status bar sits on a top gradient (60% black) with white icons, which stays in place while the cover scrolls. Controls on a photo use M2p (3.2), built on both. No photo: the placeholder with the same gradient under the text, and without the category icon, which a long title would cover. |
| Photo placeholder | When an activity has no photo: a small star cluster generated from the activity id, its central light in the level gold, with the category icon in `on-level` (not on the activity page). Dark field in dark theme, the negative in light theme. The same activity always has the same cluster. Built on the web for the cards and the Create preview (look PR 2), the panel and the activity page. It also takes the place of a photo that cannot be loaded, for example one that was just removed, and of the photo on an invitation to an invite-only activity until the viewer has a place (ADR 0031). |
| Activity photo | D-32, ADR 0031. Built on the web's Manage and Create pages and on Android's Edit (A1.19) and Create (A1.20) pages. Optional. Only the host can add or replace it (draft or published before start) and can remove it at any time; cleared on cancellation and host account deletion (ADR 0028). On the web the original is a JPEG, PNG or WebP of up to 20 MB (owner, 2026-12-27): the host chooses a 16:9 part with `react-easy-crop` (drag, arrow keys, zoom), and the browser sends only that part, at most 1600×900 and never enlarged, so the rest of the photo and its EXIF/GPS stay on the device. The server takes JPEG/PNG/WEBP up to 5 MiB and re-encodes it to a single `1600×900` 16:9 sRGB WebP with EXIF/GPS stripped (INV-23). A wrong format (HEIC too) or size is said at once, before anything is sent. On Manage the photo is a block of its own above the form; adding, replacing and removing it are saved at once, and what the host has typed in the form stays. The dialog fades in without growing, because the cropper measures its place. When the photo could not be saved, the dialog stays open with the chosen part, to try again; if the activity has started or was cancelled meanwhile, it closes and a toast says why. A toast also says that a photo was not saved or removed when the host has left the Edit tab by then. From the start on only Remove photo is left, near the bottom of the page, and it asks first. On the web's Create page the same block is above the form, and the preview and the check before publishing show the photo. It stays on the open page until Publish: draft, photo, publish. While it is sent the button says so, for 60 s at most. If it fails nothing is public yet: the check stays open, says why, and offers Publish activity again and Publish without the photo, which also takes an earlier photo off the draft. The photo can still be changed when the other fields are locked. A reload keeps the text but not a photo that was not sent, and the block says to choose it again. On Android the photo is a card in the first step of Edit. `expo-image-picker` cuts the 16:9 part (JPEG quality 0.7), which is saved at once; the server makes it smaller and removes its EXIF/GPS. A part over 5 MiB or 24 megapixels is not sent and the card says so; a PNG or WebP original is cut to a PNG and gets there sooner. After a failure the part stays, with Save photo to try again. From the start on Manage only has Remove photo, which asks first. On Create the same card is in the first step, but the photo stays on the phone until Publish: draft, photo, publish. The preview shows it. If the photo fails nothing is public yet: the check stays open, says why and that the activity is not published, and offers Publish activity again and Publish without the photo. The photo can still be changed when the other fields are locked. It stays while the host is on another page, but not when the app closes: the card then says to choose it again. |
| LevelBadge | Built on the web in look PR 2 (#84) and on Android in A1.03 (#87): the card, the activity page and the level picker. A tag filled with the level gold, `on-level` text, the same in both themes: All levels with no dots, Beginner with 1, Intermediate with 2, Advanced with 3 small dots. The text is always visible. Every activity has a level and shows it: the host picks it in every category, and the default is All levels (11, Create). |
| LevelPicker | Built on web in PR 6 (#81, ADR 0026; LevelBadge since look PR 2, #84) and on Android as `LevelSheet` in A1.03 (#87). Inside the web ActivityPanel it replaces the panel's content instead of opening a dialog (built in #101/#109). A dialog or sheet with three choices (Beginner, Intermediate, Advanced), the activity level shown above them; a member or someone waiting sees "Your level" (or "Not set" for an RSVP from before levels) and can change it until the start. Accepting an offer asks nothing. Shown before joining or entering the waitlist when the category asks for a level. Pre-filled with the last choice in that category, visible and editable. A mismatch shows a note and does not block joining. Only the user and the host see it. |
| ParticipantRoster | Members only: the host, confirmed people and people with an open offer (7.4). Everyone else sees counts only (INV-20). Today only the host has it, on the Manage page. |
| MessageBubble | Plain text only (INV-22). Own messages use `primary`. Sender name and avatar appear once per group of consecutive messages. States: sending, sent, failed with Retry. A system notice is a centred box, at most 448 px wide, with the same 16 px side margins as a message. |
| ChatComposer | M3 pill, grows up to 5 lines [P]. Enter sends and Shift+Enter adds a line on desktop. On phone, Enter adds a line and the button sends. Enter during IME composition never sends. Plus menu: poll, gear. |
| PollCard | Question, options, bars, vote count, own choice marked with a check and text. Voting can change until the poll closes. Follow the implemented poll type and closing rules. |
| GearItem | Shared item: one claimant (INV-28), states open, claiming, claimed by you, claimed by someone else. Private items are visible only to their owner. |
| HostCard | Respects host visibility. A private host shows the placeholder to people outside the activity. |
| PriceSelector | Free or a price. The price is information only. The app never collects or tracks payment. |
| ActivityStats | Built in PR 5. Heatmap (20 weeks) and radar are always shown, including with no data. Empty heatmap: the full grid in the lowest shade. Empty radar: the grid and all 12 category axes with no shape. Below them: "Your activity will show up here." Both count host-confirmed attendance only, and a short note says so. The radar scale has a minimum maximum of 5. On narrow screens the radar uses category icons, with names and counts listed below. Heatmap: five grey steps for 0, 1, 2, 3 and 4+ a day (`--heat-0` to `--heat-4`), light to dark in light theme and dark to bright in dark theme (owner, 2026-12-23): light `#D6D6D6`, `#949494`, `#6B6B6B`, `#404040`, `#0B0B0C`; dark `#363636`, `#6E6E6E`, `#999999`, `#C8C8C8`, `#F5F3EE` (the last one changed on 2026-12-24). On the card the steps with attendance measure 3.03, 5.33, 10.37 and 19.67:1 in light and 3.81, 6.82, 11.61 and 17.52:1 in dark; the empty step is 1.45:1 and 1.61:1 on purpose, and the daily counts have a table. Neutrals only (OKLab chroma at most 0.01, as 3.1), so colour-blindness does not change them. Radar: a `teal` line with a faint `violet` fill (look PR 2). Both have a text alternative. Loading shows a skeleton; failure shows Retry. The owner's own attendance rate is a separate card, visible only to them (D-09). It is never shown to anyone else. |

### 7.3 Categories

Built in PR 5 (ADR 0026, migration 0036). Labels come from i18n, order from the API. Icons are coolicons Duotone (3.5), one local component per key below on the web; the App follows in U4. An unknown key gets a neutral icon.

| Category | Icon | Asks for level |
|---|---|---|
| Sports | `trophy` | yes |
| Tabletop Games | `dice` | yes |
| Video Games | `gamepad` | yes |
| Outdoor & Adventure | `mountain` | yes |
| Fitness & Wellness | `dumbbell` | yes |
| Music & Performance | `music-notes` | yes |
| Arts & Crafts | `palette` | yes |
| Food & Drink | `utensils` | no |
| Learning & Workshops | `graduation-cap` | yes |
| Social & Meetups | `users` | no |
| Volunteering | `hand-heart` | no |
| Culture & Trips | `building-arch` | no |

The API flag decides whether a participant is asked for their own level when joining. The UI does not hard-code this table. The flag does not touch the activity level: the host picks the activity level in every category, and the default is All levels (ADR 0026, decision 4).

### 7.4 JoinCTA state machine (MUST)

```mermaid
stateDiagram-v2
  [*] --> Available
  [*] --> Full
  Available --> ChooseLevel: Join
  ChooseLevel --> Pending: confirm
  Available --> Pending: Join, no level asked
  Pending --> Joined: server confirms
  Pending --> Full: last seat taken
  Pending --> Error: request failed
  Error --> Pending: Retry
  Full --> PendingWaitlist: Join waitlist, level if asked
  PendingWaitlist --> Waitlisted: server confirms
  PendingWaitlist --> Error: request failed
  Waitlisted --> Offered: seat offered
  Waitlisted --> Full: leave waitlist
  Offered --> Pending: Accept
  Offered --> Expired: time runs out or declined
  Joined --> Available: leave
  Available --> Closed: started, ended or cancelled
  Joined --> Closed: started, ended or cancelled
```

| State | Shows | Main action |
|---|---|---|
| Available | Price, seats left | Join |
| ChooseLevel | LevelPicker | Confirm |
| Pending | Same layout; the button keeps its size and shows the small star (3.7) after `spinner.delay` | none |
| Joined | "You're in" | Open chat |
| Full | "Full" | Join waitlist |
| Waitlisted | Position; chat shown as locked | Leave waitlist |
| Offered | Reserved until a time; the chat, the address and the member details are open until then | Accept, Decline |
| Expired | What happened | The action the API allows |
| Closed | Started, ended, or cancelled with the host's reason | none |
| Error | What failed | Retry |

- Show exactly one state at a time.
- Who sees what (INV-19, INV-20). The server decides; the UI follows `viewer`:

| The viewer | Chat, polls, gear, address, member details | Reminders, the `.ics` download |
|---|---|---|
| Host | yes | reminders only while they hold a seat |
| Confirmed | yes | yes |
| Offered, before the offer ends | yes | no, only after accepting |
| Offered, after the offer ends | no, at once, even before the server has marked it expired | no |
| Waitlisted | no: a waitlisted person has no member access | no |
| Everyone else | no; after a cancellation, the people whose seat or open offer it withdrew can still read the chat | no |

- The rule for member details is INV-20. What is built is narrower: the list of people is served to the host only, on the Manage page. Confirmed and offered people see names only in the teams the host has confirmed, without levels (ADR 0030).
- The calendar is not member access. It lists hosted, confirmed, offered and waitlisted activities, each with its status in words, and the `.ics` download works for the same people. Neither ever contains the address.
- Joining is never optimistic: nothing in this table opens before the server confirms the place. Seats and the viewer's place are never taken from list data or a cache as the result of an action; they wait for the server.
- The diagram is for display. The server decides every transition. After any conflict, refetch and show the new state with a sentence such as "The last spot was taken. You can join the waitlist."
- The host sees Manage instead of Join.

---

## 8. L4 Features, L5 Shell and information architecture

### 8.1 Shell

| Part | Web | Android |
|---|---|---|
| Main navigation | Sidebar or rail: Home (renamed from "For You" in #102/#109), Explore, Notifications, Chat, History, Calendar, Profile, Settings, then Create activity, then account card | Bottom bar (M3 navigation bar, 64 dp) and left drawer |
| Global header | Phone: avatar, wordmark, and the browse region at the right. Desktop: a small header at the top right of the page with the browse region (ADR 0027; built in #106/#109) | Home and Explore: wordmark and the browse region (built in #110) |
| Context panel | Right rail at 1280 px and up (Home: from 1024 px, 3.9) | none |
| Overlay host | Radix portals, one toaster | One portal host, one toaster |
| Theme | Light, dark, system | same |
| Layouts | Auth layout, main layout | same |

Sidebar and rail (web):

- Normal: M2 glass in near-black (or white in light theme) with a very faint edge; icon and text in `muted`.
- Hover: over 150 ms an 8% state layer appears, icon and text turn `ink`, a very faint aurora (3.7) and a 4 px dot fade in on the left. Text does not move or glow.
- Selected: a 12% state layer and a 3 px line from `teal` to `violet` on the left. When the page changes, the line slides to the new item in 250 ms.
- Pressed: a 10% state layer and scale 0.98. Keyboard focus: the 2 px `teal` ring.
- Rail: the item name appears in a tooltip after `hover.open` (400 ms). The rail never expands by itself. Create is a normal rail item.
- Create activity in the full sidebar is an outline button (5) with a thin aurora ring on hover (3.7).
- Unread counts are neutral number badges. Where only a dot is used, it is `teal` with an accessible label.

Android specifics:

- Splash about 1 s with the monochrome icon and the GatherX wordmark, then sign-in, or Home if signed in (owner, 2026-12-25; built in #111). Never extend the splash beyond that on purpose.
- The status bar is hidden only on sign-in, sign-up and password reset. Its icons switch per screen: dark over light content, light over a photo or a dark screen.
- Home: wordmark, browse region and avatar; then For You and the category sections, as on the web (11). Pinned categories are Explore's tabs, not Home tabs (built in #110).
- Bottom bar: 64 dp high, icon 24 dp, 4 dp between icon and label. The Notifications item is labelled "Alerts" (section 2).
- Explore contains search and filters. There is no separate search page.
- The drawer's edge swipe must not fight the system back gesture. The avatar button always opens it too.
- Back closes the top overlay first, then goes to the previous screen.

### 8.2 Features

| Feature | Responsibility |
|---|---|
| Auth | Sign in, sign up, verify email, reset password, onboarding |
| Home | For You (from interests, ADR 0027), the category sections, the next activity (built: #102/#109 web, #110 Android) |
| Explore | Search, pinned categories, category, date and level, Filters (weekend, free, time of day, price, seats left, sort); the browse region from the header, no region control of its own (built: #102/#109 web, #118 Android) |
| Activity | Panel and full page, details, join, waitlist, leave, copy link |
| Create | Create, edit, preview, publish |
| Chat | Group list, conversation, details panel with polls and gear |
| Calendar | Month, agenda, reminders, `.ics` |
| Notifications | List, filters, read state |
| History | Joined and hosted activities, host again |
| Profile | Own view, public view, edit (with location, ADR 0027) |
| Hosting | Edit, cancel, members, attendance. Lives inside the activity, not in Settings |
| Settings | Account (Account information, Change your password, Delete account), appearance, privacy, language, notifications |

Poll, gear and hosting are parts of Chat or Activity. They do not need their own top-level routes.

### 8.3 Navigation rules

- Every page has a real URL or route. Refresh and shared links open the same page.
- Unread counts and dots have an accessible label. Tapping the active tab scrolls to top.
- An unfinished feature is hidden, not shown as disabled. During the Android rebuild, approved placeholder screens are the only exception.

---

## 9. Interaction system

These rules cut across all layers. They are not extra components. "Where" names the layer that implements the rule once.

### 9.1 Input and gesture (输入与手势精度)

| Term | Rule for GatherX | Level | Where |
|---|---|---|---|
| Touch slop (触摸容差) | A small finger movement is still a tap. Use `touch.slop`. | MUST | L1, L2 |
| Hit area expansion (热区扩展) | Small icons get a full-size target without looking bigger. Targets do not overlap. | MUST | L1 |
| Hysteresis (滞回) | Different limits to start and cancel a drag. | WHEN dragging exists | L2 |
| Pointer capture (指针捕获) | A drag keeps working when the pointer leaves the element. | WHEN | L2 |
| Pointer cancel (指针取消) | On cancel, return to the state before the gesture. Never submit. | MUST with any drag | L2 |
| Gesture disambiguation (手势消歧) | Lists scroll vertically first. A horizontal gesture starts only after clear horizontal movement. | WHEN | L2 |
| Axis lock (轴向锁定) | Once a direction is chosen, keep it until release. | WHEN | L2 |
| Inertia, snapping (惯性滚动, 滚动吸附) | Native scrolling only. Never write a scroll engine. | WHEN | L2 |
| Rubber band (弹簧回弹) | Android sheet and drawer only, with `spring.gesture`. | WHEN | L2 |
| Hover intent, menu debounce (悬停意图, 菜单防抖) | Use Radix behaviour and the hover tokens. No custom timers per feature. | MUST | L2 |
| IME composition (组合输入) | No search or send while composing Chinese text. | MUST | L2, L3 |
| Drag alternative | Every drag action also has a button or menu way. | MUST | L2 |

Custom gestures are allowed only for the Android drawer, the Android sheet, the phone web activity panel sheet (#101/#109), the avatar crop and category reordering.

### 9.2 Motion (运动与动画)

| Term | Rule | Level |
|---|---|---|
| Easing (缓动) | `ease.enter` for entering and responding, `ease.exit` for leaving. | MUST |
| Interruptible (可中断动画) | Input is never blocked by an animation. A menu can be closed while opening. On web, restarting from the current CSS state is enough. | MUST |
| Spring (弹簧), velocity continuity (速度连续性) | Android: release speed carries into the spring. | WHEN dragging |
| FLIP | Allowed for category reordering, which the drag library already handles. | WHEN |
| Shared element (共享元素转场) | Only for opening an activity: the card grows into the ActivityPanel, or the photo banner into the full page's cover (3.7). Web: View Transitions with the crossfade fallback. Android: the installed Reanimated only, otherwise the crossfade. | WHEN |

### 9.3 Perceived performance (感知性能)

| Term | Rule | Level |
|---|---|---|
| Instant feedback (即时反馈) | Something visible changes within 100 ms of any input. | MUST |
| Flicker-free loading (防闪烁加载) | Use `spinner.delay`: a short wait shows nothing. Data is shown as soon as it arrives; `spinner.min` never holds it back. Keep old content while refetching. | MUST |
| Waiting states | Built on web (#95; the photo fade with the activity photo). Under `spinner.delay` (300 ms) nothing is shown. After it, a skeleton in the shape of the content with the starlight sweep (3.7), never the word "Loading" on screen; a screen reader still hears a short status text. A pending button shows the small star and keeps its size. A photo shows its star dust base, then fades in. After `wait.slow` (about 10 s) one sentence and "Try again" appear. With reduced motion the skeleton is a still grey. Only `transform` and `opacity` move. | MUST |
| Reading ahead | Built on web for activity cards/panel and Explore filters (#101, #102, #109). Hovering or focusing a link reads only the page's code and translations ahead. Data is read on press (pointer down or Enter), never on hover, so nothing counts as an impression. Opening the ActivityPanel shows the list's data first. Changing a filter keeps the old results, dimmed with `aria-busy`, until the new ones arrive. | MUST |
| Progressive rendering (渐进渲染) | Show the page frame first, then each section. One slow section does not block the page. | MUST |
| Preloading (预加载) | Load the route on hover or focus where the router supports it. No speculative data requests that would count as impressions (Reading ahead above). | WHEN |
| Frame pacing (帧间隔稳定性) | No long tasks while scrolling. Long lists are virtualised. Check on a real mid-range phone before release. | MUST |

Budget: static entry JS, gzip: reminder at 225 kB, hard limit 250 kB. Charts, calendar, crop and chat load with their route. Judge waiting times on a production build (`vite build` and preview), never on the dev server, which loads every module unbundled.

### 9.4 State continuity (状态连续性)

| Term | Rule | Level |
|---|---|---|
| Focus restore (焦点恢复) | After closing an overlay, focus the trigger. If it is gone, focus the nearest heading. | MUST |
| Scroll restore (滚动恢复) | Back returns to the same list position. | MUST |
| Scroll anchoring (滚动锚定) | Loading older messages does not move the visible ones. Auto-scroll only when already near the bottom, otherwise show "New messages". | MUST |
| Draft (草稿) | Create form and unsent chat text survive refresh and navigation. Cleared on publish, send and sign-out. | MUST |
| URL state | Filters, tabs, search text and selected date. | MUST |
| Page state | Signing in returns the user to the page they came from. Signing in never joins an activity by itself. | MUST |

### 9.5 Visual perception (视觉感知工艺)

| Term | Rule | Level |
|---|---|---|
| Optical alignment (光学对齐) | See 3.5. Text and icon share a visual centre line. | MUST |
| Visual weight (视觉重量) | One strongest element per view, normally the primary button. | MUST |
| Gestalt (格式塔) | Related items sit closer than unrelated ones. Prefer space over lines and boxes. No card inside a card. | MUST |
| Figure and ground (图底关系) | Floating layers are clearly separate through material, border or shadow. | MUST |
| Type craft (字体工艺) | Tabular numbers, real ellipsis, no single-word last line in headings where the browser supports `text-wrap: balance`. | MUST |

### 9.6 Cognitive UX (认知与信息架构)

| Term | Rule | Level |
|---|---|---|
| Hick's law (希克定律) | At most 5 bottom items and about 7 menu items. One main action. | MUST |
| Tesler's law (泰斯勒定律) | The system takes the complexity: remember the region, pre-fill level and venue. | MUST |
| Progressive disclosure (渐进披露) | Show the basics first. Optional fields such as gear stay closed until opened. | MUST |
| Natural mapping (自然映射) | A drawer from the left closes to the left. Menus grow from their button. | MUST |
| Mental model (心智模型) | One word per concept everywhere: Join, Leave, Waitlist, Host. | MUST |

### 9.7 Accessibility (无障碍)

- MUST: WCAG 2.2 AA as the target, with zero axe violations on every route in both themes.
- Everything works with a keyboard on web and TalkBack on Android. Order follows the visual order.
- Semantic elements first. `aria-current` on navigation, `aria-pressed` on toggles, one `h1` per page.
- Never use colour alone (非纯色编码). Selected, full, joined and error also have text or an icon.
- Live updates: polite announcements for new messages in the open chat, alert for errors only.
- Font scaling (动态字号), reduced motion, reduced transparency and dark theme all work together.
- Set the page language when the locale changes.

### 9.8 Resilience and feedback (容错与可靠性)

| Term | Rule | Level |
|---|---|---|
| Idempotency (幂等性) | A retry or double tap never creates two results. Reuse the existing API keys and `client_message_id`. | MUST |
| Race control (竞态控制) | Cancel or ignore old responses. The latest input wins. | MUST |
| Optimistic update (乐观更新) | Only: mute, mark read, category order, the user's own pending message. Roll back on failure with a message. | MUST |
| Never optimistic | Join, waitlist, accept, leave, cancel, gear claim, poll vote, attendance, publish. | MUST |
| Undo (撤销) | For reversible small actions only. Destructive actions use a confirm dialog. | WHEN |
| State machine (状态机) | Joining uses 7.4. Any flow with four or more states lists its states before coding. | MUST |
| Recovery (恢复) | Every error keeps the user's input and offers the next step. Reconnect in the background, show a banner only if it lasts more than 5 s [P]. | MUST |

### 9.9 System suggestions (AI 交互)

GatherX has no chat assistant and generates no text. These rules cover recommendations and team formation (ADR 0030).

| Term | Rule | Level |
|---|---|---|
| Human in the loop (人在回路) | Suggested teams apply only after the host confirms. | MUST |
| Diff review (差异审阅) | After "Shuffle again", show who moved, with one button that brings the previous teams back. A new suggestion keeps the team numbers that most people already had, because its own order is random. One that gives the same teams again says so and changes nothing else; in a small activity this is common. | MUST |
| Autonomy (自主性调节) | The host can move people by hand, and the system does not override it. When somebody joins or leaves meanwhile, the host's teams stay as they are, and the host looks at the change before confirming. | MUST |
| Trust calibration (信任校准) | Say why an activity is suggested only when the reason is true and comes from the API. Never show a no-show probability or risk (INV-13). | MUST |
| Shortfall warning (人数不足提示) | Built on the web (T-W8.02), on the manage page and the host's own view of the activity page. Only the host sees it, for the whole activity, in words only, never as a percentage and never who (INV-13). It shows from 24 hours before the start until the start, when the chance that fewer than the minimum come is over 25%, there are at least five confirmed participants besides the host and at least as many bookings as the minimum; ADR 0029 has the full rule. With no warning, or no answer, the page says nothing: that does not mean that enough people will come. | MUST |
| Ghost text (幽灵文本) | Not used. | NO |

---

## 10. State management

| Kind | Examples | Lives in |
|---|---|---|
| UI state | Hover, open dialog | Component state |
| Form state | Create form, field errors | React Hook Form with zod |
| Navigation state | Page, filters, tab (the browse region is server data in the user's settings, ADR 0027; today Explore keeps an area in the URL) | Router or URL |
| Server state | Activities, seats, messages, votes | TanStack Query only |
| Persistent local state | Theme, language, drafts, reading position | Local storage on web, native storage on Android |

- Never copy server data into component state or a global store.
- The web needs no global UI store library; PR 3 removed zustand from the web. Android keeps its current zustand uses until U4 checks whether they can go.
- Live events update or invalidate the query cache. REST remains the source of truth.
- Clear all user data from cache and storage on sign-out. Tokens are never in web storage.
- Never show membership, gear ownership or message delivery before the server confirms it.

---

## 11. Screen patterns

| Screen | Pattern |
|---|---|
| Sign in | Desktop: brand panel left, dark with white stars in both themes (3.10), form right, download card with QR code. Phone: form first, download link instead of QR. No photos. |
| Onboarding | Username, then 1 to 5 interests. No level question. No region question (ADR 0027; built in #106/#109 web, #110 Android). |
| Home | Built in #102/#109 (web) and #110 (Android) (D-39): the star field at the top; a search field that opens Explore; For You on top (ranked, from interests in the browse region); then one section per category of the 12, each with "See all" (Explore with that category); a category with no activity is not shown; right rail with the next activity and a create prompt (3.9 for 768 to 1279 px). No tabs: Nearby, This weekend and Free only are gone. The browse region is in the header (8.1). Do not call an unranked section "For You". |
| Explore | Built in #102/#109 (web) and #118 (Android) (D-39): search at the top (`/search?q=` redirects here), pinned categories (three) with `+`, then category, date and level, each updating the result count at once; Filters holds weekend, free, time of day, price, seats left and sort; chosen filters are removable pills with "Clear all"; one line names the browse region (no region control here); result count and card grid; with no result, it says which filter to remove to find activities; Back keeps the filters and the list position. |
| Activity | The full page, for a direct link, a refresh, editing and managing; from a list an activity opens in the ActivityPanel (7.2, built on web in #101/#109 and on Android in #120). Share copies the link and shows "Link copied" (built on Android in #90 and everywhere on web by #125). Cover photo with title and date, then category and LevelBadge, time, seats, price and level, description, host, gear preview for members only (the gear API refuses non-members), members if allowed. The info card (time, place, seats, Join) is the right column from 1024 px; below 1024 px the page is one column with the info card right after the cover (3.9). Sticky action bar on phone, one state at a time. The cover grows with a long title instead of cutting it. Address only for members (7.4). |
| Create | Shorter form (#98/#109, #114 web; #116 Android): one place box searching across every area, meeting point under the place, Today / Tomorrow / Pick date, two folded optional parts ("Add tags" first), live preview beside the form on desktop, and Save draft, Preview and Publish at the bottom. Draft saved locally, without a photo that was not sent (7.2). Region plus venue name and address, never coordinates. Capacity includes the host. The title field hints at a concrete name such as "Badminton doubles". The host picks the activity level in every category; the default is All levels. |
| Leave, cancel | Confirm dialog with consequences: seat released, claimed gear released, chat closes. Cancelling needs a reason that members can read. The host cannot leave and sees only the actions the API allows. |
| Chat | Desktop: list, conversation, details panel. Phone: list, then conversation with Back. Header shows date, time, venue and price. Waitlisted activities appear locked. Details panel: overview, members, gear. |
| Calendar | Month grid, Monday first, plus agenda. Today button. Joined and hosting are told apart by label or icon as well as shade. |
| Notifications | Unread first or filtered, mark all read, each item opens its target. No archive for now. |
| History | Grouped by month, filters, "Host again" opens a new draft with no date and no guests. |
| Profile | Own view and public preview. Follow the visibility setting. Private and missing profiles show the same 404. The location (a region, optional) shows in the header (ADR 0027; built in #105, #111, #112). An old username redirects to the current profile for 90 days, only for a viewer who may see it; others get the same 404. It is never given to anyone else, and the redirect stops at once when the account is deleted (built in #105, #112, #115). Edit profile, in this order: banner, avatar, display name, bio, location, with a Preview (built in #106/#109, #111, #112). Header, then ActivityStats (heatmap and radar side by side on desktop, stacked on phone), then Groups and History. There is no Stats tab; an old `?tab=stats` link still opens the profile normally. |
| Settings | Section list left, content right; on phone, list then section; route `/settings/:section?/:item?` (#112). Uses ListGroup. Account information (username, changeable once every 30 days, not case-sensitive and unique, with the 90-day redirect said beside it; email, read-only; no phone) and Change your password are built (#105, #111, #112), and the region and profile images have left Settings (#106/#109, #110, #111). Delete account is built on backend (#115), web (#121) and Android (#128) (ADR 0028: UI with password, what is deleted and what stays as "Deleted user", open hosted activities listed, no recovery). Notifications has the Email switch, and in the App also the Push switch; both cover only the reminders a person sets (INV-24). |

### 11.1 Example: how the activity page is composed

```
L5  App shell, overlay host
L4  Activity feature: loads data, performs join
L3    ActivityCover, ActivityMeta, LevelBadge, HostCard, ParticipantRoster, JoinCTA
L2      Dialog or Sheet for LevelPicker, Toast
L1        Button, Icon, Avatar, Progress
L0          colour, radius, motion tokens
```

If focus, glass or motion is wrong here, fix the layer that owns it. Do not patch this page.

### 11.2 Copy

- Short, warm, plain: "You're in.", "A little quiet here."
- English menu items, buttons and labels have a capital on the first word only, except names (owner, 2026-12-24, D-44): "Create activity", "Edit profile". "For You" becomes "Home" (8.1).
- Buttons are verbs. Errors say what happened and what to do, without blame or codes.
- English, Simplified Chinese and Malay for every string. New Chinese and Malay strings are marked for human review before deployment.
- Times are shown in Malaysia time.

---

## 12. Never

- A brand accent colour, an accent picker or a blur slider
- Gold outside the four uses in 3.1; teal or violet outside the uses in 3.1; the aurora on a list, a form field, a chat message, the chat send button, a danger button or in the sky; green or red status on gold or on a photo
- Raised or circular Create button
- Photos other than a host's activity photo: no stock, downloaded or decorative photos, no photo as sign-in art, no chat image upload
- SF Pro, SF Symbols, or Apple's Figma files and design libraries
- Address, meeting details, member names or avatars shown to non-members
- Anyone's attendance rate shown to another person (the owner's own rate is a separate card visible only to them, D-09), a reliability score, or an individual no-show probability or risk
- Achievement badges
- MFA/TOTP, Google sign-in, a sessions list, an email-change flow, QR/GPS check-in UI, or a research consent / online experiment UI (will not be built, D-45; attendance uses host manual verification only)
- Organiser, researcher or admin UI, or labels that suggest different account types
- Payment, payment status or money tracking
- Permission logic in the front end
- Raw hex, raw durations or raw z-index inside components
- A second Dialog, Toast, Menu or Button implementation
- shadcn/ui on Android. It needs the DOM. Follow its naming and variants. `react-native-reusables` and NativeWind are not installed until the owner decides on the evaluation.
- New libraries for animation, state, gestures or components without approval
- An action that exists only in a context menu
- The word "Loading" on screen as the waiting state once 9.3's waiting states are built (screen readers keep their status text)

---

## 13. Definition of done

### 13.1 Checks for every UI PR

- [ ] The component is in the right layer and the import rule passes
- [ ] Only tokens are used; the contrast, border and hue tests pass
- [ ] All states in 4.2 that apply are implemented
- [ ] Loading, empty, error and success are handled
- [ ] Keyboard and focus work on web; TalkBack labels exist on Android
- [ ] Reduced motion (100 ms fades, still star field) and solid glass fallback work
- [ ] 375, 768 and 1440 px: no horizontal scroll, nothing covered by fixed bars
- [ ] Light and dark
- [ ] At most one filled primary button on the page
- [ ] Text on a photo measured on an all-white test photo (4.5:1); cards tested with a very bright, a very dark and a very busy photo and with no photo
- [ ] Real flow tested end to end, not only a static picture
- [ ] Entry JS stays inside the budget

### 13.2 Languages and screenshots

- Screenshots in English only, saved in the git-ignored folder and never committed.
- `zh-CN` and `ms` are covered by tests: equal keys and placeholders, no raw key on screen, no overflow, clipped text or covered button at the narrowest width, and the main flow works after switching language.
- Take a screenshot in another language only to investigate a failing test.

### 13.3 Visual review

`/dev/ui` shows every token, material, primitive and composite with its states in both themes. Update it in the same PR as the component. The owner approves the look there before it spreads to pages.

---

## 14. Rollout

Start after the role, badge, category and level PRs (PR 3 to PR 6). One PR at a time. Order (owner, 2026-12-24, D-40, replacing the D-31 and D-33 order): U0 and U1 (the look's foundation), U2 (components), then the activity panel, search, menus, Home, Explore and the browse region, then sharing, Edit profile and Settings (the immediate refusal INV-30 first, then the account deletion, each in its own PRs), then T-W8.04, T-W8.01 and T-W8.02, then the activity photo banner and U3 for the other pages, then U4 with the App.

| Step | Scope | Output |
|---|---|---|
| U0 | Gap report, no code. **Done**: [u1.md](../plans/u1.md) | A table: rule, current state, proposed change, size. Lists every token whose value would change, with old and new value |
| U1 | L0, and the parts this file gives to U1: icons (3.5, 7.3), LevelBadge (7.2) and the radar colours | **Done**: PR 1 colours, glass, shadows and radii (#83); PR 2 activity card, aurora, LevelBadge, level picker, radar colours, icons and star field (#84); PR 3 type and PR 4 motion and waiting states combined (#95) |
| U2 | L1 and L2 | Fix gaps in shared controls and overlays, web layer import rule |
| U3 | L5 and web pages | After T-W8.04, T-W8.01 and T-W8.02 and with the activity photo banner. One page group per PR: Activity and Create, Chat, the rest. Home, Explore and the shell's header come earlier, with the activity panel and the browse region (D-40) |
| U4 | Android | A1.03 to A1.08 with the same tokens and contracts. The screens already built in A1.01 to A1.03 are checked and corrected against this file too, not only new screens |

Rules for the rollout:

- There are no more full mock rounds (D-33). Home and Activity follow the round 4 mock for their look, with the structure in this file (D-39); Explore, Chat, Create, Profile and the rest are built straight from this file and `LAYOUT.md`. Every UI PR carries English screenshots (light and dark), and the owner reviews them before the merge.
- U0 reports what already complies. Compliant code is left alone.
- U0 lists every token whose value changes from 2.0 to 2.1 (old and new value). U1 makes the change with the owner's review on `/dev/ui`. Do not change a token silently.
- A step that would need a new dependency, an API change or a file move stops and asks first.