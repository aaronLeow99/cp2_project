# GatherX layout reference

Page structure for the web app and the Android app: what is on each page and in which order.
Visual rules (colour, type, spacing, materials, motion) are only in `docs/design/ui-spec.md`; this
file holds no visual values. Precedence: ui-spec.md section 0.3.

## What is binding

- **Layout and information structure: binding.** Build every page on this layout.
  Improving or polishing it is welcome; changing its structure needs owner approval.
- **Sample content is placeholder.** Real categories come from `GET /categories`.
- **Unfinished features stay hidden** (ui-spec.md section 8.3).
- The original sample canvas and `glass-list.png` were removed on 2026-12-22; this file and
  ui-spec.md replace them.

## Web app

### Shell

Desktop, 1280 px and wider: left sidebar.
1. The text wordmark "GatherX" at the top, with no logo mark (ui-spec.md section 0.5; D-32).
2. Navigation, 8 items, with unread markers: Home (renamed from "For You" in #102/#109), Explore,
   Notifications, Chat, History, Calendar, Profile, Settings.
3. "Create activity" under the list, as an outline button (ui-spec.md section 2). The page's only
   filled button stays its main action.
4. The account card at the bottom (avatar, name, @username) opens the account menu: Profile,
   Hosted (opens History on its Hosting tab), Sign out.

The browse region (ADR 0027) sits in a small header at the top right of the page; on a phone it is
the right-hand item of the top bar (built in #106/#109).

768 to 1279 px: an icon rail with the same items; Create is a normal rail item. Below 768 px: a top bar with the account
drawer and the wordmark, and a bottom bar with Home, Explore, Create, Chat, Notifications
(ui-spec.md section 2), where Create is a normal item and Notifications is labelled "Alerts" (its accessible name and the
page title stay "Notifications"). The drawer holds Hosted, Profile, History, Calendar, Settings and Sign out.
A chat room on a phone hides both bars. A right rail appears on some pages from 1280 px (Home: from 1024 px).

### Pages

| Page | Route | Layout |
|---|---|---|
| Sign in | `/login` | Two columns: brand panel (wordmark, headline, one-line pitch, category chips, location line); sign-in form (email or username, password, forgot password, Sign in, create account link). "Get the app" card with a QR code. Phone: form first, download link instead of the QR code. |
| Sign up, verify email, forgot and reset password | `/signup`, `/verify-email`, `/forgot-password`, `/reset-password` | The sign-in layout with one form each. |
| Onboarding | `/onboarding` | Username, then 1 to 5 interests. No level question (ADR 0026). No region question (ADR 0027; built in #106/#109). |
| Home | `/` | Built in #102/#109 (D-39): a search pill that opens Explore; For You (ranked, from the interests, in the browse region); then one section per category of the 12 with "See all" (Explore with that category), hiding a category with no activity. No tabs. Right rail: the next activity and a "Short a player?" create prompt. 1024 to 1279 px: two card columns with the right rail on the right. 768 to 1023 px: two card columns, the right-rail content above the card list. |
| Explore | `/explore` | Built in #102/#109 (D-39): search field at the top; pinned categories (three) with `+` to edit and reorder; category, date and level, each updating the count at once; a Filters button with weekend, free, time of day, price, seats left and sort; chosen filters as removable pills with Clear all; one line naming the browse region (no region control); result count; card grid; with no result, which filter to remove. Back keeps the filters and the list position. |
| Search | `/search` | Redirects to `/explore?q=` (built in #102/#109). |
| Activity panel | `/a/:slug` over the list | Built in #101/#109 (D-39): opened from a card in any list. Desktop: centred; phone: rises from the bottom, drag down to close, always a close button. Photo, level, title, date and time, area, price, seats, host, short description, one main action, Copy link, View details. Choosing a level happens inside it. Back closes it at the same list position; a direct link or a refresh shows the full page. No address for non-members. |
| Activity | `/a/:slug` | The full page: direct links, refresh, editing and managing. Copy link copies at once, as in the ActivityPanel and the card menu. Cover photo with title and date on it; category and level tag; time, seats, price and level; description; host; gear preview for members (non-members see no gear); members if allowed (who counts as a member: ui-spec.md 7.4); action panel (right column on desktop, sticky bar on phone). From 1024 px two columns; below 1024 px one column: cover, the info card (time, place, seats and Join), then the description and the rest (ui-spec.md 3.9). Signed-out visitors get the share preview instead. Where teams are on, the host, members and people with an open offer see the confirmed teams without levels, and the host gets a link to the Teams tab of Manage (T-W8.04). A result of the teams shows as a place beside each team name ("1st place", "Shared 1st place"; "Draw" for two teams), and nothing about ratings. |
| Manage activity | `/a/:slug/manage` | Opened by the host: edit, cancel, members, teams, attendance, invites. The activity's photo is a block at the top of the edit tab: add, replace or remove it, saved at once and apart from the form; from the start on only Remove photo is left, beside Cancel activity at the bottom (built on the web, ADR 0031). The Teams tab shows only while teams are on: suggest, move people by hand with a menu, confirm, and who has no team yet; levels beside the names, for the host only (T-W8.04). From the start until 24 hours after the end the same tab has the result: two teams are Team 1 won, Team 2 won or Draw; three or more get a place each. Save, change and clear; while there is a result the teams cannot change. It is under the teams, or first when the teams are only there to read as the tab opens. After the 24 hours it says that the result is final, or that none was entered. Shortfall warning in words: built in #108 (backend) and #117 (web) (T-W8.02). |
| Create | `/create` | Shorter single-page form: the activity's photo as a block on top (sent on Publish), one place search across areas, meeting point, Today/Tomorrow/Pick date, folded optional parts (Add tags first), live preview beside the form on desktop, and Save draft, Preview and Publish at the bottom (#98/#109, #114). Location = area, venue name and address only. The host picks the level in every category; the default is All levels. A Teams switch shows when the category asks for a level and there are at least 4 spots (T-W8.04; also in the edit form). |
| Chat | `/chat/:slug?` | Desktop: chat list, conversation, details panel (overview, members, gear, leave). Phone: list, then the conversation with Back. |
| Notifications | `/notifications` | Filters, then one list. |
| Calendar | `/calendar` | Month grid with an agenda for the selected day; reminders and `.ics`. |
| History | `/history` | Participation and Hosting tabs (`/hosted` redirects to the Hosting tab), grouped by month, with join again and host again. |
| Profile | `/u/:username` | Header (banner, avatar, name, bio, and optional location, built in #105 and #112, ADR 0027); then the heatmap (20 weeks) and the category radar, side by side on desktop and stacked on phone, always shown, also with no data; then Groups (own profile only) and History. The owner also sees their own attendance rate card. Edit profile opens a dialog on the own profile (built in #106/#109 and #112, D-39): banner, avatar, display name, bio, location, then a Preview. An old username redirects here for 90 days, only for a viewer who may see the profile, and stops at once when the account is deleted (built in #105, #112, #115). Built in PR 5 (there is no Stats tab). Signed-out visitors see the public layout when the profile is public. |
| Settings | `/settings/:section?/:item?` | Section list on the left: Account, Appearance, Privacy, Language, Notifications. Phone: the list, then one section. Account information and Change your password built in #105 and #112, with region and profile images removed in #106/#109. Delete account page built on the web (backend #115, ADR 0028). Notifications has the Email switch; the Push switch is in the Android app only (owner, 2026-12-27). |

Activity card, everywhere it appears: a 16:9 photo banner on top (the host's photo, or a
generated placeholder), then the info area: category, date and start time, title, area and price,
then the level tag and the seats. The level tag is in the info area, never on the photo. The
host's photo is built on the web and on Android (ADR 0031: added on Manage and Create on the web and on
Edit and Create on Android). The panel, the activity page and the public share page show the same
photo; without one the share page has only its title. From a list the card opens the activity panel;
right-click or long press opens a menu whose items are all reachable elsewhere too (web only;
in the App the same actions are on the activity page).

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
| Onboarding | One step per screen: username, then interests (no region: ADR 0027, built in #110) |
| Home | Wordmark, browse region and avatar; the Your next activity card when there is one; For You; then the category sections, as on the web (built in #110) |
| Explore | Fixed search field and filter button; pinned categories; selected filters; result count; activity list. Filters open in a sheet. Same filters as the web, no region control (built in #118) |
| Activity | From a list, the activity opens as a sheet first, as the web's panel. Cover photo with title and date on it; category and level tag; time, seats, price, level; description; host; gear preview for members; members if allowed. Copy link shows "Link copied"; no system share menu (built in #90). Fixed action bar at the bottom, one state at a time |
| Join | Level sheet when the category asks for a level, then the result on the activity screen (built on Android in #87; web since PR 6) |
| Create, edit | Full screen, three steps matching the web's form (#116): idea; time and place; spots and fee. Edit has the activity's photo above the first step's fields: add, replace or remove it, saved at once (A1.19); from the start on only Remove photo is left, on Manage. Create has the same card; its photo is sent on Publish (A1.20). The host picks the level in every category, default All levels. Preview before publishing |
| Manage activity | Opened from the activity by its host: edit, cancel, copy link (#90), members, attendance, invites. Shortfall warning in words |
| Teams | Opened from the activity: teams as stacked groups. The host can generate, adjust and confirm, and enter the result |
| Chat list | Rows with activity, last message, time and unread count. Waitlisted activities appear locked |
| Conversation | Header with activity and date; messages; composer above the keyboard. Plus menu for poll and gear |
| Chat details | Full screen from the header: overview, members, gear, mute, leave |
| Notifications | Filters, then a list. Each item opens its target. Attendance verification reminders included |
| Calendar | Month at the top, agenda for the selected day below |
| History | Joined and Hosted tabs, grouped by month, with join again and host again |
| Profile | Header (with optional location, #111), then the heatmap and the category radar (stacked, always shown), then groups and history. The owner also sees their own attendance rate card. Edit opens a full screen with location and preview (#111) |
| Settings | Grouped list, then one screen per section; Account information and Change your password built in #111; Delete account screen (#128); Notifications has the Push switch and what keeps push from this phone (A1.21) |

### Differences from the web

The web and the App have the same features; only the arrangement may differ (D-39).

- Android only: push notifications, splash screen, drawer.
- Web only: download QR card, keyboard shortcuts, right-click, the share preview page and the public
  profile for signed-out visitors, and the developer pages `/status` and `/dev/ui`.
- Create is three steps on Android and one page with three sections on the web.
- Any other difference needs the owner's approval and a reason in the parity table.
