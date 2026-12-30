# T-W4.04 Chat UI

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Owner-approved 2026-12-18 (answers to the plan questions, then the sender-name decision). No API
change in this task: the chat API, `/ws/me` and the sender fields (PR #28) are all in place.

## Routes and layout

- `/chat` lists conversations; `/chat/:slug` opens one. Both lazy, inside the signed-in shell.
- Desktop (from 768 px): list 288 px and the room; the details panel sits beside the room from
  1280 px and is a side sheet below that. One screen, like the Refined Mono prototype. Phone: two levels, list then room with a back button. A room hides the
  shell's top bar and bottom nav; the composer sits above the keyboard (visual viewport height).
- Nav "Chat" becomes a link. The nav shows one dot (no number) when any unmuted chat has unread
  messages. `GET /chats` is requested after the first screen has rendered (idle), then kept
  fresh by `chat.message_created`; the shell loads that code lazily so it is not in the first
  screen's JavaScript.

## List

Title, last-message preview (sender name, or the notice text), time, unread count, mute icon.
Search filters the loaded conversations by title only (no API change). No "waiting for a spot"
block. Empty state when the viewer has no chats.

## Room

- Header: activity name, member count, host; info button. Strip with date, place, price.
- Messages: `react-virtuoso` (lazy, only on the chat routes), newest at the bottom, older pages on
  scroll up (`before` cursor), day separators in Asia/Kuala_Lumpur, own messages on the right, other
  senders with initial avatar (black and white) and name; the host's name carries a "Host" tag.
  A text message with a null `sender_name` shows "Deleted user". Text is always a text node.
- Pending bubbles with `client_message_id`; a failed send shows Retry (same id, idempotent).
  The T-W4.01 rate limit shows the translated retry message as a toast.
- Live: `chat.message_created` fetches `after=<last id>` until caught up; also after a reconnect
  (`resumed`) and on focus. REST history stays authoritative. Marks read through the last visible
  message while the tab is focused, debounced 1 s.
- System notices as centred strips, three languages: `cancelled`, `time_changed` (times in
  Malaysia time), `venue_changed` (no address), `gear_renamed` ("{from} renamed to {to}"; when
  `from` or `to` is missing, "A shared item was renamed").
- Read-only room (cancelled or finished): the composer is replaced by the read-only note. When the
  activity is cancelled, the note shows the reason read from the activity detail (only then
  requested), as a text node.
- Composer: Enter sends, Shift+Enter new line, 1,000 characters, `enterkeyhint="send"`.

## Info panel

Invite (the existing share dialog), Mute and Unmute (`PUT chat/mute`), Leave (the same
confirmation dialog and the same `useRsvpAction` as the activity page), a link to the activity.
No Remind (reminders arrive in W5), no member list (no roster for members).

## Files (all under `features/chat/` unless noted)

`api.ts` (queries, send, read, mute), `timeline.ts` (day grouping, notice text), `useChatRoom.ts`,
`unread.ts` (the dot), `components/*` (list, room, bubble, notice, composer, info panel);
`routes/ChatRoute.tsx`; `components/ui` unchanged. The leave confirmation moves out of
`RsvpPanel.tsx` into a shared file. New namespace `chat` in en, zh-CN and ms (ms keys in
`review.json`). New dependency: `react-virtuoso` (owner-approved).

## Not in this task

Polls (T-W4.05), photos, check-in chips, pinned announcements, @mentions, fees and media tabs,
reminders, member list, "waiting" block.

## Tests

Unit: timeline grouping and day boundaries, notice text (including the missing-name case),
unread dot rule (muted chats do not count). Playwright with a mocked API and socket: list and
unread, send with pending then confirmed, failure and retry, live message, older page, read-only
with reason, the four notices in zh-CN and ms, leave, mute, keyboard, axe at 390 and 1440 px in
light and dark, first-screen requests (no `/chats` before idle).

## W4 wrap-up on Android

**Replaced (owner decision, 2026-12-21).** Android Chrome refuses the `__Host-` CSRF cookie on
`http://localhost` (`InvalidPrefix`), so the web cannot sign in on a phone without local HTTPS,
and testers use the app. A1.05 runs the checklist below against the app's native chat screen on
the emulator ([a1.md](a1.md) section 3). Mobile-web keyboard behaviour stays unverified until a
deployment with HTTPS exists (PLAN.md Known issues). The original plan follows for reference.

Owner decision (2026-12-19): run this on Android at the start of A1, alongside
the initial device checks. Use an Android Studio emulator or a USB-connected Android phone.
Run `adb reverse tcp:5173 tcp:5173` and open
`http://localhost:5173` in the phone's Chrome. Chrome treats localhost as a secure origin,
so the `__Host-` cookies work and `WEB_ORIGIN=http://localhost:5173` stays the same.
The localhost setup needs no HTTPS or firewall change.
Run the API and Vite as in the [W4 exit run](web-roadmap.md#w4-exit-run-real-stack)
and sign in as a second member in a browser on the PC. Record the device, Android and Chrome
versions, pass or fail, and a screenshot for each check. Record failures in PLAN.md Known issues.

- Composer: with the keyboard open the box and Send are above it, with the header and the last
  message in view; the box grows to about 120 px and stops; Enter on the keyboard and the Send
  button both send; closing the keyboard restores the layout; rotating keeps it right; the
  Android back gesture goes from the room to the list.
- Phone room: the bottom bar shows in the list, is gone in the room, and does not return when
  the keyboard opens.
- Poll card: readable from 360 to 430 px wide, long options wrap, each option is easy to tap;
  voting, changing and withdrawing work; counts follow a second account live; a closed poll and
  a read-only chat show it frozen; look at zh-CN, ms and dark mode once.
- Poll dialog: with the keyboard open the Start poll button can still be reached; adding and
  removing options, the deadline choices, the error messages and closing (focus returns to the
  button) work.
- TalkBack: the options are read as a group named by the question, and each count as "N votes".
