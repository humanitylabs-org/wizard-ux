# Mission Control: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): an original phosphor-green control room
where each of the owner's chats is a status feed on the console wall. All art is CSS; no film, agency or game names.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`; `index.html` loads `../look-api.js` then
`look.js` and carries the Look CSP meta tag. wizard-os issue 1743.

## look.json
`{ "look": 1, "id": "mission-control", "name": "Mission Control", "api": "wizard.look/1", "entry": "index.html",
"preview": "preview.png", "shells": ["desktop", "phone"], "theme": { "bg": "#040b07", "ink": "#b9f7c8", "accent":
"#3dff86" }, "permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }`
plus author Wizard, a two-sentence description and one option `scanlines` (toggle, label Scanlines, default on: faint
horizontal CRT lines over the whole screen; off removes them).

## Windows
Wizard's own windows opened from this Look are console panels: monospace, 4 px corners, a 1 px phosphor-green edge
with a glow, tab title bars, square bubbles (the owner's phosphor green with near-black ink, the agent's dark green
with pale green ink). Desktop: a side panel on the right with the wall beside it; phone: a sheet.
`"windows": {"fontFallback": "mono", "radius": 4, "border": {"width": 1, "color": "#3dff86", "style": "solid"},
"shadow": "glow", "titlebar": "tab", "bubbles": {"shape": "square", "owner": {"bg": "#3dff86", "ink": "#04140a"},
"agent": {"bg": "#0c2214", "ink": "#b9f7c8"}}, "place": {"desktop": "side-right", "phone": "sheet"}}`

## Scene
- Monospace type. Green-black background (`#040b07`) with a faint green glow at the top; optional scanlines
  (`body::after`, a 3 px repeating gradient, pointer-events none).
- A sticky deck at the top (dark green gradient, 2 px phosphor line under it), 72 px clear on the right for the
  Settings cog: "MISSION CONTROL" in wide-spaced glowing green caps, an amber mission clock ("MET 14:05:09", ticks every
  second, aria-hidden), a count line ("7 FEEDS · 2 LIVE · 2 ALERT", "NO SIGNAL" when empty), then the console buttons,
  one per app from `apps.list`, wrapping onto more rows: a raised dark-green key (bottom edge 3 px, presses down when
  tapped) with the app icon tinted green, the name in caps and an amber badge when `badge` is set. Tap:
  `apps.open(id, tapped element)`.
- The wall: three banks with a faint 24 px grid: "ALERT · Needs you" (amber heading), "LIVE · Working" and "NOMINAL ·
  Done" (green headings), each with a two-digit count on the right. Below 760 px they stack; 760 px and up they stand
  side by side (min height 60vh). Empty bank lines: "No alerts. Board is green.", "No live feeds.", "Nothing on file
  yet."
- "TRANSMIT" bottom centre: a square-cornered green-outlined key with a red record lamp, glowing; `compose.open()`.
- No chats at all: "No feeds on the wall. Transmit to open one."
- `prefers-reduced-motion`: no animation.

## Feeds (one `<button data-id>` per chat, at most 48, newest first)
- A grid row: a 12 px round lamp on the left, the title (up to two lines), a status tag on the right; below, a feed line in
  caps and the time as "T+10M" / "T+2H" / "T+3D". aria-label "<title>: needs you | working | ready | snoozed".
- `working` (LIVE): the lamp blinks hard green/dark once a second; the feed line starts with a green "> " and ticks
  every second through DOWNLINK ACTIVE / TELEMETRY STREAMING / PROCESSING plus a changing six-digit hex code.
- `needs-you` (ALERT): amber left edge and tint, an amber lamp that pulses, a filled amber "ALERT" tag, amber feed
  line "AWAITING GO / NO-GO" or "HOLDING FOR CREW INPUT".
- `ready` (NOMINAL): a steady glowing green lamp, green "NOMINAL" outline tag; "NEW REPORT ON FILE" and a bold title
  while unread, otherwise "ALL SYSTEMS NOMINAL" or "SIGNAL ARCHIVED".
- `snoozed` (STANDBY, in the Nominal bank): dark unlit lamp, darker green title and tag "STANDBY" (dimmed by colour,
  never by opacity).
- Tap a feed: `chats.open(id, tapped element)`. Feeds are kept between paints so focus stays put.

## Phone menu

Under 760 px the consoles leave the deck for a fixed console bar at the bottom (the deck's green line on top), one row
scrolling sideways, with Transmit centred above it; the deck scrolls away with the wall. Its two bottom corners (64 x
64 px) stay free for Wizard's own Home (left) and Settings (right), and nothing the owner needs is left at the top
(LOOKS.md, the phone menu at the bottom).

## Contrast
Ink `#b9f7c8`, dim text `#7fb592`, snoozed `#8fb39b` and amber `#ffb02e` / `#e8b866` all pass 4.5:1 on the panels
(`#08160e`, `#071209`, `#171003`); filled amber tags use near-black ink. Lamps are 3:1 or more against the rows.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; `ready()` after the first draw; then
`chats.watch` keeps the wall current. A one-minute repaint keeps the T+ times right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
