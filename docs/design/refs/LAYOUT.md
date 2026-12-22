# GatherX layout reference

Page structure for the web app and the Android app: what is on each page and in which order.
Visual rules (colour, type, spacing, materials, motion) are only in `docs/design/ui-spec.md`; this
file holds no visual values. Precedence: ui-spec.md section 0.3.

## What is binding

- **Layout and information structure: binding.** Build every page on this layout.
  Improving or polishing it is welcome; changing its structure needs owner approval.
- **Sample content is placeholder.** Real categories come from `GET /categories`.
- **Unfinished features stay hidden** (ui-spec.md section 8.3). Decided features that are not in
  the code yet are tagged **Approved, not built**, with the PR or task that builds them.
- The original sample canvas and `glass-list.png` were removed on 2026-12-22; this file and
  ui-spec.md replace them.

## Web app

### Shell

Desktop, 1280 px and wider: left sidebar.
1. The text wordmark "GatherX" at the top, with no logo mark (ui-spec.md section 0.5; D-32).
2. Navigation, 8 items, with unread markers: For You, Explore, Notifications, Chat, History,
   Calendar, Profile, Settings.
3. "Create activity" under the list, as an outline button (ui-spec.md section 2). The page's only
   filled button stays its main action.
4. The account card at the bottom (avatar, name, @username) opens the account menu: Profile,
   Hosted (opens History on its Hosting tab), Sign out.

768 to 1279 px: an icon rail with the same items; Create is a normal rail item. Below 768 px: a top bar with the account
drawer and the wordmark, and a bottom bar with For You, Explore, Create, Chat, Notifications
(ui-spec.md section 2), where Create is a normal item and Notifications is labelled "Alerts" (its accessible name and the
page title stay "Notifications"). The drawer holds Hosted, Profile, History, Calendar, Settings and Sign out.
A chat room on a phone hides both bars. A right rail appears on some pages from 1280 px.

### Pages

| Page | Route | Layout |
|---|---|---|
| Sign in | `/login` | Two columns: brand panel (wordmark, headline, one-line pitch, category chips, location line); sign-in form (email or username, password, forgot password, Sign in, create account link). "Get the app" card with a QR code. Phone: form first, download link instead of the QR code. |
| Sign up, verify email, forgot and reset password | `/signup`, `/verify-email`, `/forgot-password`, `/reset-password` | The sign-in layout with one form each. |
| Onboarding | `/onboarding` | Username, home area, then 1 to 5 interests. No level question (ADR 0026; today the web still asks a level per interest until PR 6). |
| For You | `/` | Search pill and area chip on one row; tabs For You, Nearby, This weekend, Free; sections of activity cards with "See all". Right rail: the next activity and a "Short a player?" create prompt. 1024 to 1279 px: two card columns with the right rail on the right. 768 to 1023 px: two card columns, the right-rail content above the card list. |
| Explore | `/explore` | Pinned categories (three) with `+` to edit and reorder; filters (when, price, area) as pills; result count; card grid. |
| Search | `/search` | Search field, the same filters and results as Explore. |
| Activity | `/a/:slug` | Cover photo with title and date on it; category and level tag; time, seats, price and level; description; host; gear preview for members (non-members see no gear); members if allowed; action panel (right column on desktop, sticky bar on phone). From 1024 px two columns; below 1024 px one column: cover, the info card (time, place, seats and Join), then the description and the rest (ui-spec.md 3.9). Signed-out visitors get the share preview instead. Teams entry for the host and members: **Approved, not built** (T-W8.04). |
| Manage activity | `/a/:slug/manage` | Opened by the host: edit, cancel, members, attendance, invites. Shortfall warning in words: **Approved, not built** (T-W8.02). |
| Create | `/create` | Three numbered sections (idea; time and place; spots and fee) with a live preview beside the form on desktop; review before publishing. Location = area, venue name and address only. The host picks the level in every category; the default is All levels. |
| Chat | `/chat/:slug?` | Desktop: chat list, conversation, details panel (overview, members, gear, leave). Phone: list, then the conversation with Back. |
| Notifications | `/notifications` | Filters, then one list. |
| Calendar | `/calendar` | Month grid with an agenda for the selected day; reminders and `.ics`. |
| History | `/history` | Participation and Hosting tabs (`/hosted` redirects to the Hosting tab), grouped by month, with join again and host again. |
| Profile | `/u/:username` | Header (avatar, name, bio); then the heatmap (20 weeks) and the category radar, side by side on desktop and stacked on phone, always shown, also with no data; then Groups (own profile only) and History. The owner also sees their own attendance rate card. Edit profile opens a dialog on the own profile. **Approved, not built** (PR 5): today the charts sit in a Stats tab. Signed-out visitors see the public layout when the profile is public. |
| Settings | `/settings/:section?` | Section list on the left: Account, Appearance, Privacy, Language, Notifications. Phone: the list, then one section. |

Activity card, everywhere it appears: a 16:9 photo banner on top (the host's photo, or a
generated placeholder), then the info area: category, date and start time, title, area and price,
then the level tag and the seats. The level tag is in the info area, never on the photo. The
host's photo: **Approved, not built** (activity photo banner, D-32).

Developer pages, not for users: `/status`, `/dev/ui`.

## Android app

Same features, data, wording and states as the web, arranged for a phone. Visual rules are in
`docs/design/ui-spec.md`. Feature coverage is tracked in the parity table in `docs/plans/a1.md`.

### Shell

- Bottom bar: Home, Explore, Create, Notifications, Chat. Five equal items, no raised button. The
  Notifications item is labelled "Alerts" on the bar; its accessible name and the screen title stay
  "Notifications".
- Left drawer: avatar, name, @username, Profile, History, Calendar, Settings, Sign out.
  It opens from the avatar or by swiping from the left edge.
- The bottom bar is hidden in a conversation, in Create, and while the keyboard is open.
- Detail screens open above the tabs with a Back button. Each tab keeps its own scroll position.
- Short tasks use a sheet. Long forms use a full screen.

### Screens

| Screen | Layout, top to bottom |
|---|---|
| Sign in, register, reset password | Full screen, no status bar. Wordmark, form, main button, secondary links |
| Onboarding | One step per screen: username, then region, then interests |
| Home | Wordmark and avatar; fixed glass tabs (For You, pinned categories, `+`); the Your next activity card when there is one; vertical activity list |
| Explore | Fixed search field and filter button; selected filters; result count; activity list. Filters open in a sheet |
| Activity | Cover photo with title and date on it; category and level tag; time, seats, price, level; description; host; gear preview for members; members if allowed. Fixed action bar at the bottom, one state at a time |
| Join | Level sheet when the category asks for a level, then the result on the activity screen. **Approved, not built** (ADR 0026, PR 6) |
| Create, edit | Full screen, three steps: idea; time and place; spots and fee. The host picks the level in every category, default All levels. Preview before publishing |
| Manage activity | Opened from the activity by its host: edit, cancel, share, members, attendance, invites |
| Teams | Opened from the activity: teams as stacked groups. The host can generate, adjust and confirm. **Approved, not built** (T-W8.04) |
| Chat list | Rows with activity, last message, time and unread count. Waitlisted activities appear locked |
| Conversation | Header with activity and date; messages; composer above the keyboard. Plus menu for poll and gear |
| Chat details | Full screen from the header: overview, members, gear, mute, leave |
| Notifications | Filters, then a list. Each item opens its target |
| Calendar | Month at the top, agenda for the selected day below |
| History | Joined and Hosted tabs, grouped by month, with join again and host again |
| Profile | Header, then the heatmap and the category radar (stacked, always shown), then groups and history. The owner also sees their own attendance rate card. Edit opens a full screen |
| Settings | Grouped list, then one screen per section |

### Differences from the web

- Android only: push notifications, splash screen, drawer.
- Web only: download QR card, keyboard shortcuts, the share preview page and the public profile
  for signed-out visitors, the separate `/search` page (Android searches in Explore), and the
  developer pages `/status` and `/dev/ui`.
- Nearby, This weekend and Free are filters in Explore, not Home tabs.
- Pinned categories are Home tabs on Android; on the web they are on Explore.
- Create is three steps on Android and one page with three sections on the web.
- Any other difference needs the owner's approval and a reason in the parity table.
