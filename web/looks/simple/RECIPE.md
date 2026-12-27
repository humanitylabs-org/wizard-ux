# Simple: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): calm, minimal and easy for anyone, the
opposite end from Pasture. No characters, no animation. Files: `look.json`, `index.html`, `look.css`, `look.js`,
`preview.png`, and `look-api.js` (the shell's client: `../look-api.js` for a built-in Look, a copy in the folder for
an owner's Look).

## look.json
`{ "look": 1, "id": "simple", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#f6f5f1", "ink": "#1d1d1b", "accent": "#2f6fd6" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and two options: `text` (choice: large, larger; default large: 18 px or 21 px base type) and `dark` (toggle, default
off: a near-black page with light text).

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look (a chat, the composer, an app,
Settings) are calm and plain: the ordinary sans type, 14 px corners, a thin grey edge, plain title bars with no line, round bubbles with the owner's in blue. The window keeps the whole screen (`place: full`) so everything stays big and readable.
`"windows": {"fontFallback": "sans", "radius": 14, "border": {"width": 1, "color": "#d6d3cc", "style": "solid"}, "shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#2f6fd6", "ink": "#ffffff"}}, "place": "full"}`

## Page
- System sans-serif type, 18 px base, warm off-white page (#f6f5f1), white cards with a light grey 1 px edge and
  16 px corners. One centred column, at most 760 px wide, 16 px side padding, 52 px clear on the right of the title for
  the desktop's Settings cog.
- "Your chats" as the page title.
- The bottom menu, fixed at the bottom at every size (the page colour, a 1 px grey line on top), near the thumb:
  first one plain row of apps from `apps.list` (76 px white tiles with the icon (36 px), the name and a red badge when
  `badge` is set; centred, scrolling sideways when it overflows; tap: `apps.open(id, tapped element)`), then one
  writing box (56 px tall, 2 px grey edge, at most 600 px wide, 64 px clear of each bottom corner for Wizard's own Home
  and Settings on a phone) reading "Write to Wizard…" in grey with a blue "Start" chip on its right. Tapping anywhere
  on it calls `compose.open()`, so Wizard's own composer opens, ready to type in (the Look never sends anything
  itself). The page leaves 190 px at its foot so nothing hides under the menu.
- Three groups with small grey uppercase headings and a count: "Needs you · 1" (`needs-you`), "Working · 2"
  (`working`), "Ready · 3" (`ready` and `snoozed`). An empty group is hidden. Phone: one card per row; 760 px and
  wider: two cards per row.
- Each card: a 12 px dot (red for needs you, blue for working, dark when unread, grey otherwise), the title in
  semibold (extra bold when unread) and one grey line: "Waiting for your answer", "Working on it", "New reply",
  "Snoozed" or "Ready", then " · 5 min ago". Needs-you cards get a 2 px red edge on a pale warm background. Tap a card:
  `chats.open(id, tapped element)`. At most 60 cards, newest first. The page repaints once a minute so the times stay right.
- No chats: "No chats yet. Write above to start one."

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()` within 5 s; then
`chats.watch` keeps the cards current.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
