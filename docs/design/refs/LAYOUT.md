# GatherX web layout reference (approved sample)

Source: the owner's approved design canvas "GatherX Web 界面 Sample" (Dec 2026).
The sample is one exported file, `GatherX Web 界面 Sample.html`, holding all the artboards
(Login, For You, Explore, Sidebar, Create, Chat, Calendar, Profile, Notifications, History,
Settings). Open it directly in a browser; read it for structure, spacing and content order.

## What is binding

- **Layout and information structure: binding.** Build every page on this layout.
  Improving or polishing it is welcome; changing its structure needs owner approval.
- **Colours: not binding.** Colours come from `docs/design/ui-spec.md` (the four
  references: Apple Liquid Glass, X, Telegram, shadcn/ui) and `tokens.css`.
  Ignore the hex values in these files.
- **Sample content is placeholder.** Activity names, counts, prices and categories
  are made up. Real categories come from `GET /categories`. "LAN party" was dropped.
- **Not yet built backend features stay hidden** (for example "Continue with Google"
  until T-W7.06). Do not draw controls that do nothing.

## Shell (Sidebar artboard), desktop >= 1280 px

X-style left sidebar, ~260 px:
1. The text wordmark "GatherX" at top (no icon, never translated; D-14).
2. Nav, 8 items, pill-shaped rows, active row bold with a light fill, unread badges:
   For You, Explore, Notifications, Chat, History, Calendar, Profile, Settings.
3. "Create" primary pill button under the nav.
4. Account card pinned at the bottom (avatar, name, @username), links to Profile.

Tablet and phone are not drawn in the sample. Proposed mapping (owner to confirm):
768-1279 px icon rail with the same 8 items; < 768 px bottom bar with 5 items
(For You, Explore, Create, Chat, Notifications) and the rest from the avatar menu.

## Pages

| Artboard | Route | Layout |
|---|---|---|
| Login | `/login` | Two columns: left dark brand panel (wordmark, headline, one-line pitch, category chips, location line); right sign-in form (email or username, password, forgot password, Sign in pill, create account link). Floating "Get the app" card with QR code, bottom right. Phone: single column, form first, QR replaced by a download link. |
| Home | `/` For You | Main column: search pill + region chip on one row; tabs under it; sections of activity cards in a grid (cover with category, price tag, slots and time; title; date) with "See all". Right rail (~300-340 px): "Your next games" card, "Short a player?" create prompt. |
| Explore | `/explore` | Categories with pinned three + "+"; list of activities for the chosen category and area. |
| Create | `/create` | Form as a dialog over the page, with a side panel (preview or summary). Location = area, venue name, address only. |
| Chat | `/chat` | Three columns, Telegram-like: chat list, conversation, group info panel. |
| Calendar | `/calendar` | Month grid main; side panel with the selected activity and reminders. |
| Notifications | `/notifications` | Single list. |
| History | `/history` | Grouped by month. |
| Profile | `/u/:username` | Header (avatar, name), current groups, history, 20-week activity heatmap, "what they play" radar; edit profile dialog on own profile. |
| Settings | `/settings` | Section nav on the left: Account, Dashboard, Appearance, Security and privacy, Language. |

## Other references in this folder

Same rules: structure is binding, colours and content are not.

| File | Shows | Used by |
|---|---|---|
| `glass-list.png` | Grouped list in glass: leading icon, label, trailing value and chevron; separators start at the label | `ListGroup` / `ListRow` (T-W1.09) |
## Android app

Same features, data, wording and states as the web, arranged for a phone. Visual rules are in
`docs/design/ui-spec.md`. Feature coverage is tracked in the parity table in `docs/plans/a1.md`.

### Shell

- Bottom bar: Home, Explore, Create, Notifications, Chat. Five equal items, no raised button.
- Left drawer: avatar, name, @username, Profile, History, Calendar, Settings, Sign out.
  It opens from the avatar or by swiping from the left edge.
- The bottom bar is hidden in a conversation, in Create, and while the keyboard is open.
- Detail screens open above the tabs with a Back button. Each tab keeps its own scroll position.
- Short tasks use a sheet. Long forms use a full screen.

### Screens

| Screen | Layout, top to bottom |
|---|---|
| Sign in, register, reset password | Full screen, no status bar. Wordmark, form, main button, secondary links |
| Onboarding | One step per screen: region, then interests |
| Home | Wordmark and avatar; fixed glass tabs (For You, pinned categories, `+`); vertical activity list |
| Explore | Fixed search field and filter button; selected filters; result count; activity list. Filters open in a sheet |
| Activity | Cover with title and date; time, seats, price, level; description; host; gear preview; members if allowed. Fixed action bar at the bottom, one state at a time |
| Join | Level sheet when the category asks for a level, then the result on the activity screen |
| Create, edit | Full screen, three steps: idea; time and place; spots and fee. Preview before publishing |
| Manage activity | Opened from the activity by its host: edit, cancel, share, members, attendance |
| Teams | Opened from the activity: teams as stacked groups. The host can generate, adjust and confirm |
| Chat list | Rows with activity, last message, time and unread count. Waitlisted activities appear locked |
| Conversation | Header with activity and date; messages; composer above the keyboard. Plus menu for poll and gear |
| Chat details | Full screen from the header: overview, members, gear, mute, leave |
| Notifications | Filters, then a list. Each item opens its target |
| Calendar | Month at the top, agenda for the selected day below |
| History | Joined and Hosted tabs, grouped by month, with join again and host again |
| Profile | Header, then groups, history and activity charts. Edit opens a full screen |
| Settings | Grouped list, then one screen per section |

### Differences from the web

- Android only: push notifications, splash screen, drawer.
- Web only: download QR card, keyboard shortcuts, share preview page.
- Nearby, This weekend and Free are filters in Explore, not Home tabs.
- Any other difference needs the owner's approval and a reason in the parity table.