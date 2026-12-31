# Team Chat: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a team messaging app where every one of the
owner's chats is a teammate posting a status update. No message text is ever shown, only the title and the state.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client:
`../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "team-chat", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#fbfaf7", "ink": "#1f1d2b", "accent": "#5a48d6" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `sidebar` labelled Sidebar (choice: dusk, daylight; default dusk: a deep indigo sidebar `#2a2440`;
daylight makes it pale lilac `#eeebf6` with dark text).

## Windows
Wizard's own windows opened from this Look feel like the same chat app: sans type, 10 px corners, a thin lilac-grey
edge, a soft shadow, plain title bars, round bubbles (the owner's violet with white text, the agent's pale lilac with
dark text). On a desktop a panel on the right with the feed beside it; on a phone full screen.
`"windows": {"fontFallback": "sans", "radius": 10, "border": {"width": 1, "color": "#dcd8e6", "style": "solid"}, "shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#5a48d6", "ink": "#ffffff"}, "agent": {"bg": "#efedf6", "ink": "#1f1d2b"}}, "place": {"desktop": "side-right", "phone": "full"}}`

## Layout
- System sans stack, 15 px. The page never scrolls; only the feed (and the phone strip, sideways) does.
- Desktop (760 px and wider): a 240 px sidebar on the left in the sidebar colour, then the feed. The sidebar holds a
  workspace badge (an orange rounded "W" square) and "Wizard HQ", a "CHANNELS" heading with `# needs-you`,
  `# working`, `# ready`, each with a count pill and a coral unread dot when any chat in it is unread (its name bold
  then), and an "APPS" heading with one row per app from `apps.list`: icon (20 px), name, a red badge when `badge`
  is set. 80 px kept empty at the bottom of the sidebar for the shell's cog corner; feed rows keep 64 px clear on the
  right.
- Phone (below 760 px): a 64 px header in the sidebar colour ("W" badge and "Wizard HQ", 72 px clear on the right for
  the cog); the sidebar becomes the bottom menu (below).
- Tap a channel: the feed scrolls to that channel's section. Tap an app: `apps.open(id, element)`.

## Feed
- Three sections in the order `# needs-you`, `# working`, `# ready`, each opened by a sticky divider line ("# working
  · 2"). Inside, one message per chat, newest first like every chat list; each chat appears exactly once.
- A message is one button: a 40 px rounded-square avatar with the title's initials in white on one of eight deep
  colours picked by a hash of the chat id (all at least 4.5:1 with white), a small presence dot on its corner (green
  working, red needs you, violet ready, grey snoozed); the title in bold as the teammate's name, the relative time
  ("10 min ago", "2 h ago", "3 d ago"), and the status line:
  - `needs-you`: "needs your answer", bold red `#c8343f`.
  - `working`: "is working on it…", amber-brown `#9a5a00`.
  - `ready`: "finished: ready for you", green `#1f7a46`.
  - `snoozed`: in # ready, "snoozed this for later", name and line in grey `#5f5b6e`, avatar greyed.
  - `unread`: a small red "new" pill after the name.
  - Tap: `chats.open(id, element)`. Hover and focus: a pale lilac row, focus with a violet bar on the left.
- Empty sections: "Nobody is waiting on you.", "Nobody is busy right now.", "Nothing new to read."; no chats at all:
  "It's quiet in here. Message Wizard to get something going."
- Bottom: a dock with a full-width input-like button "Message Wizard…" and a violet return key; tap: `compose.open()`.

## Phone menu

Under 760 px the sidebar is a fixed bottom menu of two rows in the sidebar colour, with the "Message Wizard…" dock
fixed right above it. Row one: the three channels as rounded 14 px pills, centred across the full width (above the
corners, so all three always show and none hides behind a corner). Row two, 60 px tall and 64 px clear at each side:
the app pills, scrolling sideways when there are many (its right edge fades out over 28 px to show there is more). Its two bottom corners (64 x 64 px) stay free for Wizard's own
Home (left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the
bottom).

## Contrast
All text is dark on the off-white feed (dim grey `#5f5b6e` is 6:1) or light on the indigo sidebar; badges are white on
`#c8343f`. Dimming is done with colour, never opacity.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()`; then `chats.watch`
keeps the feed current (at most 48 chats; message nodes are kept between paints).

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
