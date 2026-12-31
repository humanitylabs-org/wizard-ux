# Pasture: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md). Each of the owner's chats is a sheep on a
hillside. Rebuild it from an empty folder with exactly these files: `look.json`, `index.html`, `look.css`, `look.js`,
`preview.png`, `window-bg.svg`, and the shell's `look-api.js` next to the folder (built in) or copied into it (an owner's Look, then load
it as `look-api.js` instead of `../look-api.js`).

## look.json
`{ "look": 1, "id": "pasture", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#13261a", "ink": "#eef6e4", "accent": "#7cc35c" }, "permissions": ["chats.list", "chats.watch", "chats.open", "compose.open"] }` plus
name, author, description and two options: `sky` (choice: day, dusk, night; default day) and `names` (toggle, default on).

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look (a chat, the composer, an app,
Settings) are a soft rounded card: rounded type, 22 px corners, a 2 px pasture-green edge and a soft shadow, a pasture-green title banner, pill bubbles (the owner's green, the agent's dark green) and a faint grass picture (`window-bg.svg`, a 240 x 240 tile) behind the chat. On a desktop the window is a card in the middle with the field and the flock around it (tap another sheep to open its chat in the card); on a phone it rises as a sheet with the sky and the hill above it.
`"windows": {"fontFallback": "rounded", "radius": 22, "border": {"width": 2, "color": "#7cc35c", "style": "solid"}, "shadow": "soft", "titlebar": "banner", "bubbles": {"shape": "pill", "owner": {"bg": "#7cc35c", "ink": "#13261a"}, "agent": {"bg": "#1f3a28", "ink": "#eef6e4"}}, "background": "window-bg.svg", "place": {"desktop": "center-card", "phone": "sheet"}}`

## Scene
- Top 55 %: a sky gradient (light blue to pale blue by day, orange at dusk, deep navy at night), a round sun or moon
  top right with a soft glow, two white clouds drifting left to right slowly (60 s and 80 s).
- Bottom: two rounded green hills (a lighter far one, a darker near one). The flock stands on the hills, from 48 % of
  the height down to 80 px above the bottom (the desktop's Settings row sits bottom left).
- Top left, 16 px in, 64 px clear on the right (the desktop's Settings cog can sit top right): "Pasture" and one count line
  ("12 sheep · 3 working · 1 need you").
- Bottom centre: a cream pill button "+ New chat" that calls `compose.open()`: Pasture's whole bottom menu (it draws no
  apps), clear of the bottom corners where Wizard puts its own Home and Settings on a phone.
- No chats: "No chats yet. Start one and a lamb appears."

## Sheep
- Drawn as inline SVG (76 x 56): a white fluffy body of overlapping circles, a dark brown head and ear on the left,
  four dark legs, a white eye dot. The chat title sits under it in 11 px, one line, ellipsis (hidden when `names` is off).
- Each chat keeps a random spot for the session, so sheep don't jump around on updates; lower sheep draw in front.
- Status from `chats.list`: `working` trots and wanders to a new spot every 2.8 s (2.6 s ease); `needs-you` hops
  up and down (0.7 s) with a red "!" above; `ready` and unread grazes (head down); `ready` and read, or `snoozed`,
  sleeps (lies flat, eyes shut, a "z z" floating up).
- Tap a sheep: `chats.open(id, sheep)` (the window grows from it). Wizard opens the real thread over the Look; the Look never sees messages.
- `chats.watch` keeps the flock current. At most 30 sheep (the newest chats).
- Respect `prefers-reduced-motion`: no drifting, trotting or hopping.

## Start
Load options (`options.get`, then `options.watch`) and the chat list, paint, then call `ready()` (within 5 s).

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
