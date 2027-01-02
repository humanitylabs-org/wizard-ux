# Office: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a pixel-art office where each of the owner's
chats is a worker at a desk. Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js`
(the shell's client: `../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "office", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#241a12", "ink": "#f6ead6", "accent": "#e3a44c" }, "permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open",
"voice.start"] }` plus name, author, description and one option `lights` (choice: day, night; default day).

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look (a chat, the composer, an app,
Settings) are a squarer pixel-style frame: monospace type, square corners, a 4 px amber edge and a hard pixel shadow, title bars with an amber tab line, square bubbles (the owner's amber, the agent's dark wood). On a wide desktop the window is a side panel on the right with the office floor beside it (a card below 1000 px); on a phone a sheet with the desks above it.
`"windows": {"fontFallback": "mono", "radius": 0, "border": {"width": 4, "color": "#e3a44c", "style": "solid"}, "shadow": "pixel", "titlebar": "tab", "bubbles": {"shape": "square", "owner": {"bg": "#e3a44c", "ink": "#241a12"}, "agent": {"bg": "#3a2a1c", "ink": "#f6ead6"}}, "place": {"desktop": "side-right", "phone": "sheet"}}`

## Scene
- Monospace type. The floor is a 32 px checkerboard of two browns (night: two dark purples).
- A back wall at the top (beige, a darker skirting stripe; night: slate), 64 px in on the right for the desktop's
  Settings cog, with "OFFICE" in caps.
  It scrolls away with the page: nothing the owner needs sits at the top (LOOKS.md, the phone menu at the bottom).
- The desks fill a grid (columns of at least 104 px). Each desk is a 32 x 32 canvas scaled to 96 px with
  `image-rendering: pixelated`, and the chat title on a dark label underneath (blue when unread, red when it needs you).
- The bottom menu, fixed at the bottom at every size (the beige wall again, a dark line on top): first a row of doors,
  one per app from `apps.list` (a brown door with the app's icon, its name in 9 px and a red badge when `badge` is
  set; centred, scrolling sideways when it overflows; tap a door: `apps.open(id, tapped element)`), then a yellow
  "Talk" button centred under it (`voice.start()`), 64 px clear of each bottom corner for Wizard's own Home (left) and
  Settings (right) on a phone. The floor leaves 190 px at its foot so nothing hides under the menu.
- No chats: "The office is empty. Say something and someone gets to work."

## Workers (32 x 32, redrawn every 420 ms)
- A chair back, the worker (shirt, skin and hair colours picked from the chat id's hash, so each keeps its look), a
  wooden desk with legs, a monitor on the left.
- `working`: the monitor glows and flickers cyan, both arms type alternately.
- `needs-you`: one hand up, waving, and a red "!" top right.
- `ready`, read: leaning back, feet up on the desk, a white mug.
- `ready`, unread: a white paper on the desk, hands on it.
- `snoozed`: head down, eyes closed, a "z" floating.
- Tap a desk: `chats.open(id, tapped element)`; Wizard opens the real thread over the Look. At most 40 desks, newest first.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()` within 5 s; then
`chats.watch` keeps the desks current.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
