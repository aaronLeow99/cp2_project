# GatherX UI Specification

Version 2.0, 2026-12-22, with the owner's PR 2 corrections (paths, profile statistics, rollout order). Replaces every earlier version of `docs/design/ui-spec.md`.
Applies to the React web app (`frontend/web`) and the Expo Android app (`frontend/mobile`).
Chinese terms in brackets match the owner's own vocabulary.

## 0. How to use this file

### 0.1 Reading guide for agents

| You are about to | Read |
|---|---|
| Change a colour, size, radius, shadow or duration | 3 |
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
- **Approved, not built** (with the ADR, PR or task that builds it): decided, not in the code yet. The PR that builds it removes the tag. The same tag is used in `LAYOUT.md`, `system_design.md` and `a1.md`.

### 0.3 Precedence

1. Security, privacy and research invariants (INV-xx) and accepted ADRs
2. Decisions in `PLAN.md` (D-xx)
3. This file
4. `docs/design/refs/LAYOUT.md` for page structure (Web and Android parts)
5. `docs/design/refs/GatherX_Refined_mono.html` for layout, interaction and copy tone only. Never port its code.

If two sources disagree, stop and ask the owner. Do not pick one silently.

### 0.4 Working rules

- Inspect the existing component before writing a new one. Improve it in place. Never keep two implementations of the same control.
- Plan first, wait for approval, then implement. This file is not blanket approval to change web code. Each web change still needs an approved plan.
- No new dependency without approval.
- The web app is the baseline. The Android app matches its behaviour, wording and look, using native mechanisms.
- Preserve working business logic. UI work does not change API calls, permissions or transactions.

### 0.5 Style references

| Reference | Take from it | Do not take |
|---|---|---|
| Apple Liquid Glass | Layering, floating controls, edge light | Glass behind body text |
| X | Layout density, left navigation, light overlays | Branding |
| Telegram | Grouped lists, compact chat, fast actions | Colours |
| shadcn/ui | Component structure, variants, naming | Its default theme |

The result is monochrome: black, white and off-white. The wordmark is the text "GatherX", never translated, with no logo mark in the UI. The Android launcher and splash icon are the only exception.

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

The Android folders exist on the unmerged A1.03 branch (`a1/a1.03-discover-activity`); `main` still has the A1.02 layout (`src/features/`). If a path above does not match the repository, use the real path and correct this table in the same PR.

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
| Accent colour | None. The terracotta `#AD5032` from the first prototype is not used (D-14). Primary is black in light theme, off-white in dark theme. |
| Neutral colours | The prototype's warm greys with their hue removed (section 3.1). |
| Web breakpoints | Keep 768 and 1280 px. The prototype's 760 and 1100 px, 218 px sidebar and 82 px rail are reference only. |
| Phone bottom bar, web | For You, Explore, Create, Chat, Notifications. |
| Bottom bar, Android | Home, Explore, Create, Notifications, Chat. |
| Calendar | In the sidebar on desktop, in the avatar menu or drawer on phone. Not in the bottom bar. |
| Create button | A normal navigation item. Never a raised or circular centre button. |
| Page enter motion | 180 ms (was 240 ms). |
| Spring motion | Android gesture-driven components only. Web uses timed easing, with no animation library. |
| Categories | 12 top-level categories (section 7.3). No subtypes. |
| Accounts | One user type. "Host" is a relation to one activity, never an account role. |
| Achievement badges | Removed. `Badge` in this file means a small text label only. |
| Admin UI | None. |

---

## 3. L0 Design Foundation

`tokens.css` is the web implementation of this section. Android uses the same names. Changing a token changes the whole product, so components never contain raw colours, durations, shadows or z-index values.

### 3.1 Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#F4F4F4` | `#0E0E0E` | Page background |
| `surface` | `#FFFFFF` | `#181818` | Cards, forms, body content |
| `surface-soft` | `#F7F7F7` | `#202020` | Nested areas, input fill, hover fill |
| `ink` | `#232323` | `#F2F2F2` | Main text and icons |
| `muted` | `#666666` | `#A6A6A6` | Secondary text |
| `border` | `#D6D6D6` | `#363636` | Dividers and card edges |
| `border-control` | `#858585` | `#787878` | Outline that is the only sign of a control, such as an empty checkbox |
| `primary` | `#111111` | `#F2F2F2` | Primary button, active state, own chat bubble |
| `on-primary` | `#FFFFFF` | `#111111` | Text on primary |
| `primary-soft` | `#ECECEC` | `#2E2E2E` | Selected row, selected pill |
| `success` | `#42715A` | `#7FB898` | Confirmed, saved |
| `warning` | `#7A5C12` | `#D9B45B` | Waiting, deadline close |
| `danger` | `#B34841` | `#E58A82` | Errors, destructive actions |
| `focus` | `#111111` | `#F2F2F2` | Focus ring |

Notes:

- The light neutrals come from the owner's prototype. `muted` and `border` are slightly darker than a direct conversion so they pass contrast. Dark values and `warning` are [P].
- Existing tokens for `brand-panel`, `qr-bg`, `qr-fg` and the category cover pairs stay as they are.
- Status colours appear only for status. They never decorate.
- Text on a danger button is white in light theme and `#111111` in dark theme.

Contrast (MUST): normal text 4.5:1, large text and meaningful icons 3:1, control outlines 3:1, decorative borders 1.3:1. All text and border pairs above meet this on `canvas`, `surface` and `surface-soft`. Keep the existing contrast, border and hue regression tests, and extend them to any new pair.

Colour format: hex is the source. OKLCH may be used to derive a new shade, but the result is still saved as one named token.

### 3.2 Materials

| Level | Name | Used for | Recipe |
|---|---|---|---|
| M0 | Canvas | Page background | `canvas`, solid |
| M1 | Solid surface | Activity cards, body text, chat messages, forms | `surface`, solid, 1 px `border` |
| M2 | Frosted glass | Sidebar, top bar, search bar, sticky tabs | `surface` at 80% opacity, blur 20 px, saturation 145% |
| M3 | Liquid glass | Bottom bar, floating pills, chat composer | M2 plus 1 px inner top highlight and `shadow-2` |
| M4 | Elevated | Menu, popover, dialog, sheet, toast | `surface` at 92% opacity, blur 20 px, `shadow-3` |
| M5 | Scrim | Behind modals | black at 40% light, 60% dark [P] |

Rules (MUST):

- Content a person reads for more than a glance is on M1. Never put glass under message text, forms or activity details.
- On M2 and M3, text uses `ink`. `muted` fails contrast at 80% opacity over dark content. On M4, `muted` is allowed.
- Status-coloured text is not used on glass. Use an icon plus `ink` text.
- Never place glass on glass. A menu opened from a glass bar uses M4 and is rendered through a portal.
- Fall back to solid `surface` when blur is unsupported, when `prefers-reduced-transparency` is set, or when frame rate suffers.
- No user control for blur strength or accent colour.

Web inner highlight: `inset 0 1px 0 rgb(255 255 255 / 0.6)` light, `/ 0.08` dark [P].

Android blur (Expo SDK 57):

- Wrap the scrolling content in one `BlurTargetView` and pass its ref to `BlurView` through `blurTarget`. Without this there is no blur on Android.
- Use `blurMethod="dimezisBlurViewSdk31Plus"`. It blurs on Android 12 and later and uses no blur on older versions, where the solid fallback applies.
- Share one `BlurTargetView` where possible. At most two blurred surfaces on screen: sticky tabs and bottom bar.
- Rounded blur needs `overflow: "hidden"` on the blur view.

### 3.3 Typography

- Family: Inter, self-hosted. Chinese falls back to `"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui`. No Chinese web font. Android uses the bundled Inter if A1 already includes it, otherwise the system font.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `h1` | 32 / 38, phone 27 / 34 | 650 | Page title |
| `h2` | 22 / 28 | 650 | Section title, dialog title |
| `h3` | 17 / 24 | 600 | Card title |
| `body` | 14 / 21 | 400 | Default text |
| `label` | 13 / 18 | 500 | Buttons, form labels |
| `small` | 12 / 17 | 400 | Metadata, timestamps |

- Line heights are [P]. Chinese text may need up to 1.6.
- Letter spacing: `-0.04em` for `h1` and `h2` in Latin text only, 0 for Chinese and for body sizes.
- Phone inputs use 16 px so iOS browsers do not zoom.
- Times, counts and prices use tabular numbers. Never a monospace font.
- Web sizes are in `rem`. Android respects the system font scale. Layouts must hold at 200% on web and at 1.3 on Android without lost actions.
- Titles clamp at 2 lines. Buttons never truncate in any of the three languages; let them wrap or grow.

### 3.4 Space, size and shape

Spacing: `4, 8, 12, 16, 20, 24, 32, 48, 64`. Nothing in between, except 1 px borders and optical fixes of up to 2 px with a comment.

| Radius token | Value | Use |
|---|---|---|
| `radius-xs` | 8 | Small items inside a control |
| `radius-sm` | 12 | Thumbnails, menu rows |
| `radius-md` | 19 | Compact cards, inputs with several lines |
| `radius-lg` | 22 | Activity cards, list groups, menus |
| `radius-xl` | 27 | Dialogs, sheets |
| `radius-full` | 9999 | Pills, buttons, single-line inputs, avatars |

- Concentric corners (同心圆角): inner radius = outer radius minus padding, never below 8. A 22 px card with 8 px padding holds a 14 px image. This computed value is allowed.
- Continuous corners (连续圆角): use `borderCurve: "continuous"` only where the platform supports it. Do not add a library.

| Control size | Web pointer | Touch web | Android |
|---|---|---|---|
| Minimum target | 40 px | 44 px | 48 dp |
| Icon button visual size | 36 to 40 px | 40 px with expanded hit area | 40 dp with `hitSlop` |

### 3.5 Icons

- One set: `lucide-react` on web and its React Native version if already installed. Stroke 1.75, round caps and joins.
- Sizes: 16 inline, 20 in controls, 24 in navigation.
- Icon-only buttons need an accessible name. No hand-drawn icons and no emoji as icons.
- Optical alignment (光学对齐): centre by eye where geometry looks wrong, for example a play or send icon, at most 2 px.

### 3.6 Elevation

Shadows are neutral and soft [P]. In dark theme, a lighter surface and a border carry the elevation.

| Token | Light value |
|---|---|
| `shadow-1` | `0 1px 2px rgb(0 0 0 / 0.05)` |
| `shadow-2` | `0 4px 16px rgb(0 0 0 / 0.08)` |
| `shadow-3` | `0 12px 40px rgb(0 0 0 / 0.14)` |

If the existing shadow tokens already look right, keep their values and map them to these three roles.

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
| `motion.micro` | 120 ms | Hover, colour change, menu exit |
| `motion.press` | 160 ms | Press feedback, release |
| `motion.page-enter` | 180 ms | Fade plus 5 px rise |
| `motion.popover-enter` | 220 ms | Scale 0.96 to 1 from the trigger |
| `motion.toast` | 250 ms | Toast enter |
| `motion.dialog-enter` | 260 ms | Dialog and sheet enter |
| `motion.dialog-exit` | 130 ms | Dialog and sheet exit |
| `motion.progress` | 280 ms | Capacity bar, poll bars |
| `ease.standard` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | All timed motion |
| `spring.gesture` | mass 1, stiffness 360, damping 34 | Android only: drawer, sheet, swipe release [P] |

- Press: scale 0.975. Card hover: lift 3 px, cover scale 1.035, pointer devices only.
- Animate `transform` and `opacity` only. Progress bars use `scaleX`. Never animate blur, width, height or top.
- Exits are faster than entries. Nothing loops except a loading indicator.
- Web uses CSS and Radix `data-state`. Android uses the installed Reanimated.
- Reduced motion (减少动效): remove movement and scale. Keep an instant change or a fade of up to 120 ms. State must still be clear.

### 3.8 Interaction tokens

| Token | Web | Android | Meaning |
|---|---|---|---|
| `touch.slop` | 8 px [P] | gesture handler default | Movement allowed before a tap becomes a drag (触摸容差) |
| `drag.hysteresis` | enter 8, leave 4 px [P] | same | Separate start and cancel limits so a drag does not flicker (滞回) |
| `press.long` | not used | platform default | Long press |
| `hover.open` | 400 ms [P] | none | Tooltip delay |
| `hover.close` | 100 ms [P] | none | Prevents accidental close |
| `search.debounce` | 250 ms [P] | 250 ms | Search request delay |
| `spinner.delay` | 200 ms [P] | 200 ms | Do not flash a loader for fast responses |
| `spinner.min` | 300 ms [P] | 300 ms | Once shown, keep a loader at least this long |
| `toast.default` | 4 s [P] | 4 s | Normal message |
| `toast.undo` | 6 s [P] | 6 s | Message with Undo |
| `sheet.dismiss` | WHEN draggable | 40% of height or 800 dp/s [P] | Close threshold |

### 3.9 Responsive layout

| Width | Web layout | Navigation |
|---|---|---|
| below 768 px | One column | Top bar, bottom bar, avatar drawer |
| 768 to 1279 px | One or two columns | Icon rail, 80 px |
| 1280 px and up | Main plus optional right rail | Sidebar, 264 px |

| Layout token | Value |
|---|---|
| Content maximum | 1200 px |
| Create page maximum | 1090 px |
| Chat list | about 230 px |
| Chat details panel | 312 px |
| Card grid | `repeat(auto-fill, minmax(220px, 1fr))`, gap 20; two columns on phone |

- Use container queries (容器查询) when a component appears in both wide and narrow places, such as `ActivityCard`. Use breakpoints for page layout.
- Density: one density only. No density setting.
- Safe areas: top bar, bottom bar, composer and sticky action bars respect insets on both platforms. Fixed bars never cover the last item of a list.
- No horizontal page scroll at 375 px in any language.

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
| Hover | Fill shifts one step | Pointer devices only |
| Pressed | Scale 0.975 | Within 100 ms of input |
| Focused | 2 px `focus` ring, 2 px offset | `:focus-visible` on web |
| Pending | Spinner, label stays, width does not change | Blocks a second submit, `aria-busy` |
| Disabled | 45% opacity [P] | Not focusable unless the reason must be read; the reason is visible nearby |
| Success | Icon plus text | Only after the server confirms |
| Error | `danger` icon plus text | Says what happened and what to do next |

`Success` and `Error` are used when the control itself reports a result. Otherwise use inline text or a toast.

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
| Button | Variants: primary, secondary, ghost, danger. Sizes: 40 px default, 48 px for the main action on phone. Pill shape. One primary button per view. |
| IconButton | Same states as Button. Accessible name required. Tooltip on web. |
| Link | Underlined in running text. Navigation uses a link, actions use a button. |
| Input, TextArea | Visible label, not only a placeholder. Help text below, error replaces help text and is linked with `aria-describedby`. |
| Checkbox, Radio | `border-control` outline, `primary` fill, check mark. Whole row is clickable. |
| Switch | Applies at once. If saving fails, it returns to the old value and shows an error beside it. Not used inside forms with a Save button. |
| Avatar | Image or initials. Sizes 24, 32, 40, 80. Decorative when the name is next to it. |
| Badge | Short label: category, level, Free, Host, unread count. Not an achievement. |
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
| Menu | DropdownMenu | ContextMenu, Combobox |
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
| Sheet | Phone version of Dialog for short tasks. Handle, safe area, keyboard aware. Drag to close is Android only for now, and always has a close button too. |
| Drawer | Android: opens from the left edge, contains avatar, username, profile, history, calendar, settings and sign out. Web phone: opens from the avatar. |
| Popover, DropdownMenu | M4, grows from the trigger, flips to stay on screen. Arrow keys, Home, End, type to select. Esc closes the top layer only. |
| Tooltip | Web pointer and keyboard focus only. Never the only place for needed information. |

One dialog at a time. If a second step is needed, replace the content instead of stacking. A menu or picker inside a dialog is fine.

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
| Activity | ActivityCard, ActivityCover, ActivityMeta, ActivityStatus, LevelBadge |
| Membership | JoinCTA, LevelPicker, ParticipantRoster, WaitlistCard, OfferCard |
| Chat | ChatListItem, MessageBubble, SystemMessage, ChatComposer |
| Poll | PollCard, PollOption, PollComposer |
| Gear | GearItem, PrivateGearList, SharedGearList |
| Calendar | EventItem, ScheduleItem, reminder control |
| Notifications | NotificationItem |
| Profile | ProfileHeader, ActivityStats, ActivityHeatmap, CategoryRadar |
| Host | HostCard, AttendanceRow, member actions |
| Create | ActivityPreview, PriceSelector, CapacitySelector |

Removed from the earlier list, do not build: BadgeWall, ReliabilityCard, HostMetrics, PaymentStatus, MemberFeeRow, AttachmentPreview, BannerPicker for photos.

### 7.2 Key components

| Component | Specification |
|---|---|
| ActivityCard | Generated cover with category label, `date · start`, title (2 lines), area name, level, `6/8`, price or Free. Never the address, participant names or avatars. The whole card is one link; there is no Join button on it. |
| ActivityCover | Built from the category colour pair and icon. No photos. |
| LevelBadge | **Approved, not built** (ADR 0026, PR 6). All levels, Beginner, Intermediate, Advanced. Text always visible. Hidden for categories that do not ask for a level. |
| LevelPicker | **Approved, not built** (ADR 0026, PR 6). Shown before joining or entering the waitlist when the category asks for a level. Pre-filled with the last choice in that category, visible and editable. A mismatch shows a note and does not block joining. Only the user and the host see it. |
| ParticipantRoster | Members only. Non-members see counts only (INV-20). |
| MessageBubble | Plain text only (INV-22). Own messages use `primary`. Sender name and avatar appear once per group of consecutive messages. States: sending, sent, failed with Retry. |
| ChatComposer | M3 pill, grows up to 5 lines [P]. Enter sends and Shift+Enter adds a line on desktop. On phone, Enter adds a line and the button sends. Enter during IME composition never sends. Plus menu: poll, gear. |
| PollCard | Question, options, bars, vote count, own choice marked with a check and text. Voting can change until the poll closes. Follow the implemented poll type and closing rules. |
| GearItem | Shared item: one claimant (INV-28), states open, claiming, claimed by you, claimed by someone else. Private items are visible only to their owner. |
| HostCard | Respects host visibility. A private host shows the placeholder to people outside the activity. |
| PriceSelector | Free or a price. The price is information only. The app never collects or tracks payment. |
| ActivityStats | **Approved, not built** (PR 5; today a Stats tab with four radar axes). Heatmap (20 weeks) and radar are always shown, including with no data. Empty heatmap: the full grid in the lowest shade. Empty radar: the grid and all 12 category axes with no shape. Below them: "Your activity will show up here." Both count host-confirmed attendance only, and a short note says so. The radar scale has a minimum maximum of 5. On narrow screens the radar uses category icons, with names and counts listed below. Both have a text alternative. Loading shows a skeleton; failure shows Retry. The owner's own attendance rate is a separate card, visible only to them (D-09). It is never shown to anyone else. |

### 7.3 Categories

**Approved, not built** (ADR 0026, PR 5). Labels come from i18n, order from the API. Icons are [P]; confirm each name exists in the installed icon version.

| Category | Icon | Asks for level |
|---|---|---|
| Sports | `trophy` | yes |
| Tabletop Games | `dices` | yes |
| Video Games | `gamepad-2` | yes |
| Outdoor & Adventure | `mountain` | yes |
| Fitness & Wellness | `dumbbell` | yes |
| Music & Performance | `music` | yes |
| Arts & Crafts | `palette` | yes |
| Food & Drink | `utensils` | no |
| Learning & Workshops | `graduation-cap` | yes |
| Social & Meetups | `users` | no |
| Volunteering | `hand-heart` | no |
| Culture & Trips | `landmark` | no |

The API flag decides whether a level is asked. The UI does not hard-code this table.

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
| Pending | Same layout, spinner | none |
| Joined | "You're in" | Open chat |
| Full | "Full" | Join waitlist |
| Waitlisted | Position; chat shown as locked | Leave waitlist |
| Offered | Reserved until a time | Accept, Decline |
| Expired | What happened | The action the API allows |
| Closed | Started, ended, or cancelled with the host's reason | none |
| Error | What failed | Retry |

- Show exactly one state at a time.
- Joining is never optimistic. Only a confirmed seat opens the chat, the member details and the calendar entry.
- The diagram is for display. The server decides every transition. After any conflict, refetch and show the new state with a sentence such as "The last spot was taken. You can join the waitlist."
- The host sees Manage instead of Join.

---

## 8. L4 Features, L5 Shell and information architecture

### 8.1 Shell

| Part | Web | Android |
|---|---|---|
| Main navigation | Sidebar or rail: For You, Explore, Notifications, Chat, History, Calendar, Profile, Settings, then Create, then account card | Bottom bar and left drawer |
| Global header | Phone: avatar, wordmark | Home: wordmark, then sticky tabs |
| Context panel | Right rail at 1280 px and up | none |
| Overlay host | Radix portals, one toaster | One portal host, one toaster |
| Theme | Light, dark, system | same |
| Layouts | Auth layout, main layout | same |

Android specifics:

- Splash about 0.5 s with the monochrome icon, then sign-in, or Home if signed in. Never extend the splash on purpose.
- The status bar is hidden only on sign-in, sign-up and password reset.
- Home tabs stay fixed while the list scrolls: For You, pinned categories, then `+`. They use M2 glass.
- Explore contains search and filters. There is no separate search page.
- The drawer's edge swipe must not fight the system back gesture. The avatar button always opens it too.
- Back closes the top overlay first, then goes to the previous screen.

### 8.2 Features

| Feature | Responsibility |
|---|---|
| Auth | Sign in, sign up, verify email, reset password, onboarding |
| Home | For You, pinned categories, upcoming activities |
| Explore | Search, region, category, date, price and level filters |
| Activity | Details, join, waitlist, leave, share |
| Create | Create, edit, preview, publish |
| Chat | Group list, conversation, details panel with polls and gear |
| Calendar | Month, agenda, reminders, `.ics` |
| Notifications | List, filters, read state |
| History | Joined and hosted activities, host again |
| Profile | Own view, public view, edit |
| Hosting | Edit, cancel, members, attendance. Lives inside the activity, not in Settings |
| Settings | Account, appearance, privacy, language, notifications |

Poll, gear and hosting are parts of Chat or Activity. They do not need their own top-level routes.

### 8.3 Navigation rules

- Every page has a real URL or route. Refresh and shared links open the same page.
- Unread dots have an accessible label. Tapping the active tab scrolls to top.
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

Custom gestures are allowed only for the Android drawer, the Android sheet, the avatar crop and category reordering.

### 9.2 Motion (运动与动画)

| Term | Rule | Level |
|---|---|---|
| Easing (缓动) | `ease.standard` for all timed motion. | MUST |
| Interruptible (可中断动画) | Input is never blocked by an animation. A menu can be closed while opening. On web, restarting from the current CSS state is enough. | MUST |
| Spring (弹簧), velocity continuity (速度连续性) | Android: release speed carries into the spring. | WHEN dragging |
| FLIP | Allowed for category reordering, which the drag library already handles. | WHEN |
| Shared element (共享元素转场) | Not now. Use the page enter motion. | NO |

### 9.3 Perceived performance (感知性能)

| Term | Rule | Level |
|---|---|---|
| Instant feedback (即时反馈) | Something visible changes within 100 ms of any input. | MUST |
| Flicker-free loading (防闪烁加载) | Use `spinner.delay` and `spinner.min`. Keep old content while refetching. | MUST |
| Progressive rendering (渐进渲染) | Show the page frame first, then each section. One slow section does not block the page. | MUST |
| Preloading (预加载) | Load the route on hover or focus where the router supports it. No speculative data requests that would count as impressions. | WHEN |
| Frame pacing (帧间隔稳定性) | No long tasks while scrolling. Long lists are virtualised. Check on a real mid-range phone before release. | MUST |

Budget: static entry JS, gzip: reminder at 225 kB, hard limit 250 kB. Charts, calendar, crop and chat load with their route.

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

GatherX has no chat assistant and generates no text. These rules cover recommendations and the planned team formation.

| Term | Rule | Level |
|---|---|---|
| Human in the loop (人在回路) | Suggested teams apply only after the host confirms. | WHEN T-W8.04 |
| Diff review (差异审阅) | After "Shuffle again", show who moved. | WHEN T-W8.04 |
| Autonomy (自主性调节) | The host can move people by hand, and the system does not override it. | WHEN T-W8.04 |
| Trust calibration (信任校准) | Say why an activity is suggested only when the reason is true and comes from the API. Never show a no-show probability or risk (INV-13). | MUST |
| Shortfall warning (人数不足提示) | Only the host sees it, for the whole activity, in words only, never as a percentage. It is not shown when so few people have joined that it would point to one person; the T-W8.02 plan proposes the threshold (INV-13). | WHEN T-W8.02 |
| Ghost text (幽灵文本) | Not used. | NO |

---

## 10. State management

| Kind | Examples | Lives in |
|---|---|---|
| UI state | Hover, open dialog | Component state |
| Form state | Create form, field errors | React Hook Form with zod |
| Navigation state | Page, region, filters, tab | Router or URL |
| Server state | Activities, seats, messages, votes | TanStack Query only |
| Persistent local state | Theme, language, drafts, reading position | Local storage on web, native storage on Android |

- Never copy server data into component state or a global store.
- The web needs no global UI store library; PR 3 removes zustand from the web. Android keeps its current zustand uses until U4 checks whether they can go.
- Live events update or invalidate the query cache. REST remains the source of truth.
- Clear all user data from cache and storage on sign-out. Tokens are never in web storage.
- Never show membership, gear ownership or message delivery before the server confirms it.

---

## 11. Screen patterns

| Screen | Pattern |
|---|---|
| Sign in | Desktop: dark brand panel left, form right, download card with QR code. Phone: form first, download link instead of QR. No photos. |
| Onboarding | Region, then 1 to 5 interests. No level question. |
| Home | Web: search and region on one row, tabs, card sections, right rail with the next activity and a create prompt. Android: see 8.1. Do not call an unranked section "For You". |
| Explore | Search, filter pills, result count, card grid. Empty result offers "Clear filters". |
| Activity | Cover with title and date, then time, seats, price and level, description, host, gear preview. Right column on desktop. Sticky action bar on phone, one state at a time. Address only for members. |
| Create | Three numbered sections: idea; time and place; spots and fee. Live preview beside the form on desktop. Draft saved locally. Review before publishing. Region plus venue name and address, never coordinates. Capacity includes the host. The title field hints at a concrete name such as "Badminton doubles". |
| Leave, cancel | Confirm dialog with consequences: seat released, claimed gear released, chat closes. Cancelling needs a reason that members can read. The host cannot leave and sees only the actions the API allows. |
| Chat | Desktop: list, conversation, details panel. Phone: list, then conversation with Back. Header shows date, time, venue and price. Waitlisted activities appear locked. Details panel: overview, members, gear. |
| Calendar | Month grid, Monday first, plus agenda. Today button. Joined and hosting are told apart by label or icon as well as shade. |
| Notifications | Unread first or filtered, mark all read, each item opens its target. No archive for now. |
| History | Grouped by month, filters, "Host again" opens a new draft with no date and no guests. |
| Profile | Own view and public preview. Follow the visibility setting. Private and missing profiles show the same 404. Header, then ActivityStats (heatmap and radar side by side on desktop, stacked on phone), then Groups and History. There is no Stats tab; an old `?tab=stats` link still opens the profile normally. |
| Settings | Section list left, content right; on phone, list then section. Uses ListGroup. |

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
- Buttons are verbs. Errors say what happened and what to do, without blame or codes.
- English, Simplified Chinese and Malay for every string. New Chinese and Malay strings are marked for human review before deployment.
- Times are shown in Malaysia time.

---

## 12. Never

- Orange or any other accent, accent picker, blur slider
- Raised or circular Create button
- Photos as covers or sign-in art, chat image upload
- Address, meeting details, member names or avatars shown to non-members
- Anyone's attendance rate shown to another person (the owner's own rate is a separate card visible only to them, D-09), a reliability score, or an individual no-show probability or risk
- Achievement badges
- Organiser, researcher or admin UI, or labels that suggest different account types
- Payment, payment status or money tracking
- Permission logic in the front end
- Raw hex, raw durations or raw z-index inside components
- A second Dialog, Toast, Menu or Button implementation
- shadcn/ui on Android. It needs the DOM. Follow its naming and variants. `react-native-reusables` and NativeWind are not installed until the owner decides on the evaluation.
- New libraries for animation, state, gestures or components without approval

---

## 13. Definition of done

### 13.1 Checks for every UI PR

- [ ] The component is in the right layer and the import rule passes
- [ ] Only tokens are used; the contrast, border and hue tests pass
- [ ] All states in 4.2 that apply are implemented
- [ ] Loading, empty, error and success are handled
- [ ] Keyboard and focus work on web; TalkBack labels exist on Android
- [ ] Reduced motion and solid glass fallback work
- [ ] 375, 768 and 1440 px: no horizontal scroll, nothing covered by fixed bars
- [ ] Light and dark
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

Start after the role, badge, category and level PRs (PR 3 to PR 6), so pages are not restyled twice. One PR at a time. Order (owner, 2026-12-22, D-31): U0, U1, U2, then T-W8.04, T-W8.01 and T-W8.02, then U3, then U4.

| Step | Scope | Output |
|---|---|---|
| U0 | Gap report, no code | A table: rule, current state, file, proposed change, size. Lists every token whose value would change, with old and new value |
| U1 | L0 | Tokens, tests, `/dev/ui` before and after, owner approves the look |
| U2 | L1 and L2 | Fix gaps in shared controls and overlays, web layer import rule |
| U3 | L5 and web pages | After T-W8.04, T-W8.01 and T-W8.02. Shell, then one page group per PR: Home and Explore, Activity and Create, Chat, the rest |
| U4 | Android | A1.03 to A1.08 with the same tokens and contracts. The screens already built in A1.01 to A1.03 are checked and corrected against this file too, not only new screens |

Rules for the rollout:

- U0 reports what already complies. Compliant code is left alone.
- If an existing approved token value differs from 3.1, list it in U0. The owner chooses. Do not change it silently.
- A step that would need a new dependency, an API change or a file move stops and asks first.