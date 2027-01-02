# Guild Hall: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): an original fantasy guild hall where each of
the owner's chats is an adventurer. All art is drawn here (CSS and 24 x 24 canvases); no game assets, names or fonts.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client:
`../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "guild-hall", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#1f1510", "ink": "#f3e6c8", "accent": "#f2c14e" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `hour` (choice: evening, midnight; default evening; midnight turns the walls and floor purple-dark and
the fire redder).

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look (a chat, the composer, an app,
Settings) are a parchment card: serif type, 10 px corners, a 3 px double gold edge and a deep shadow, a gold title banner, round bubbles (the owner's gold, the agent's dark oak). On a desktop a card in the middle with the hall around it; on a phone a sheet with the hall above it.
`"windows": {"fontFallback": "serif", "radius": 10, "border": {"width": 3, "color": "#f2c14e", "style": "double"}, "shadow": "deep", "titlebar": "banner", "bubbles": {"shape": "round", "owner": {"bg": "#f2c14e", "ink": "#1f1510"}, "agent": {"bg": "#33241a", "ink": "#f3e6c8"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## Scene
- Serif type (Georgia). The floor is vertical wooden planks (46 px brown, 2 px darker seam) under a soft dark vignette.
- Rafters at the top (dark brown, a 6 px beam underneath), 64 px clear on the right for the desktop's Settings cog:
  "Guild Hall" in gold with a dark drop shadow and one count line ("6 adventurers · 2 on a quest · 1 at the board").
  It scrolls away with the page: nothing the owner needs sits at the top (LOOKS.md, the phone menu at the bottom).
- The hall holds three framed zones (dark wood panels with a light inner edge): "Quest board" (hint "Waiting for
  you"), "Out on quests" ("Working", a faint blue inner glow) and "By the fire" ("Ready", a small stone fireplace top
  right with three flickering flames). Phone (below 760 px): the zones stack and the hall scrolls vertically. 760 px and
  wider: the three zones side by side. Empty zone lines: "No quests waiting on you.", "Nobody is out right now.",
  "The fire is free."
- The bottom menu, fixed at the bottom at every size (dark brown wall, a 6 px beam on top): first a row of market
  stalls, one per app from `apps.list` (a red-and-cream striped awning over a wooden box with the app's icon (28 px),
  its name in 10 px and a gold badge when `badge` is set; centred, scrolling sideways when it overflows; tap a stall:
  `apps.open(id, tapped element)`), then a gold "Post a quest" button centred under it (`compose.open()`), 64 px clear
  of each bottom corner for Wizard's own Home (left) and Settings (right) on a phone. The hall leaves 190 px at its
  foot so nothing hides under the menu.
- No chats at all: "The hall is quiet. Post a quest and an adventurer signs up."
- `prefers-reduced-motion`: no animation.

## Adventurers (24 x 24 canvas shown at 72 px, `image-rendering: pixelated`, redrawn every 500 ms)
- The chat id's hash picks one of three kinds (knight: red cloak, grey helm, sword; mage: blue cloak and pointed hat,
  staff with a blue gem; ranger: green cloak and hood, bow) and one of four skin tones, so each keeps its look.
- Zone by `status`: `needs-you` at the Quest board, `working` Out on quests, `ready` and `snoozed` By the fire.
- `working`: walking (legs alternate), a blue glow around the sprite and a thin quest bar under it with a light that
  sweeps across (the progress glow); the mage's gem twinkles.
- `needs-you`: one hand waving and a bold yellow "!" bobbing over the head; the name label turns red.
- `ready`: sitting on a bench; while `unread`, holding a cream scroll and the name label turns amber.
- `snoozed`: sitting, eyes closed, a small "z" floating.
- The chat title sits on a dark label under each one. Tap: `chats.open(id, tapped element)`; Wizard opens the real thread over the
  Look. At most 48 adventurers, newest first.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()` within 5 s; then
`chats.watch` keeps the hall current.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
