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
