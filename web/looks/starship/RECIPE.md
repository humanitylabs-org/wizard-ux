# Starship: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): an original sci-fi bridge where each of the
owner's chats is a ship on the star map. All art is drawn here (CSS and 24 x 24 canvases); no film or game names.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client:
`../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "starship", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#070b18", "ink": "#d9ecff", "accent": "#38e1c6" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `alert` labelled Lights (choice: cruise, red-alert; default cruise; red alert turns the teal accents
coral and the panels wine red).

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look (a chat, the composer, an app,
Settings) are a console panel: monospace type, 6 px corners, a 1 px teal edge with a teal glow, title bars with a teal tab line, square bubbles (the owner's teal, the agent's deep blue). On a wide desktop a side panel on the left with the star map beside it (a card below 1000 px); on a phone a sheet with the stars above it.
`"windows": {"fontFallback": "mono", "radius": 6, "border": {"width": 1, "color": "#38e1c6", "style": "solid"}, "shadow": "glow", "titlebar": "tab", "bubbles": {"shape": "square", "owner": {"bg": "#38e1c6", "ink": "#070b18"}, "agent": {"bg": "#0f1a33", "ink": "#d9ecff"}}, "place": {"desktop": "side-left", "phone": "sheet"}}`

## Scene
- Monospace type. Deep navy space with two faint nebula glows and a tiled starfield that drifts left over 120 s.
- A bridge bar at the top (navy gradient, a 2 px teal line under it), 64 px clear on the right for the desktop's
  Settings cog: "BRIDGE" in wide-spaced teal caps and one count line ("6 ships · 2 in flight · 1 hailing").
  It scrolls away with the page: nothing the owner needs sits at the top (LOOKS.md, the phone menu at the bottom).
- The star map is three sectors with a faint 28 px grid: "Hailing" (pink heading, hint "Needs you"), "In flight"
  (teal, "Working") and "Docked" (amber, "Ready", with a ring-shaped station top right). Phone (below 760 px): the
  sectors stack and scroll vertically; 760 px and wider: side by side. Empty lines: "No hails. All quiet.", "No ships
  in flight.", "The dock is empty."
- The bottom menu, fixed at the bottom at every size (navy gradient, a 2 px teal line on top): first a row of
  consoles, one per app from `apps.list` (a dark panel with a teal top edge, the app's icon (28 px, a soft teal glow),
  its name in 9 px and a pink badge when `badge` is set; centred, scrolling sideways when it overflows; tap a console:
  `apps.open(id, tapped element)`), then a round-ended "OPEN CHANNEL" button centred under it (teal outline and glow,
  `compose.open()`), 64 px clear of each bottom corner for Wizard's own Home (left) and Settings (right) on a phone.
  The map leaves 190 px at its foot so nothing hides under the menu.
- No chats at all: "No ships out yet. Open a channel and launch one."
- `prefers-reduced-motion`: no animation.

## Ships (24 x 24 canvas shown at 64 px, `image-rendering: pixelated`, redrawn every 450 ms)
- Nose to the right: a hull (one of five pale colours from the chat id's hash), a coloured stripe (one of five), a
  dark cockpit with a light glint, two swept wings, a grey engine; the hash also picks a slim or a wide hull.
- Sector by `status`: `needs-you` Hailing, `working` In flight, `ready` and `snoozed` Docked.
- `working`: an amber engine trail that flickers in length, red and green wing-tip lights blinking, the ship drifting
  gently up and down.
- `needs-you`: nose lights flashing red and white, pink rings pulsing out from the ship, and a small "HAIL" tag.
- `ready`: amber docking clamps top and bottom; while `unread`, a teal light on the cockpit and a teal name edge.
- `snoozed`: docked and dimmed.
- The chat title sits in a small dark label under each ship. Tap: `chats.open(id, tapped element)`; Wizard opens the real thread over
  the Look. At most 48 ships, newest first.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()` within 5 s; then
`chats.watch` keeps the map current.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
