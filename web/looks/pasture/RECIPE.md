# Pasture: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md). Each of the owner's chats is a sheep on a
hillside. Rebuild it from an empty folder with exactly these files: `look.json`, `index.html`, `look.css`, `look.js`,
`preview.png`, and the shell's `look-api.js` next to the folder (built in) or copied into it (an owner's Look, then load
it as `look-api.js` instead of `../look-api.js`).

## look.json
`{ "look": 1, "id": "pasture", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#13261a", "ink": "#eef6e4", "accent": "#7cc35c" }, "permissions": ["chats.list", "chats.watch", "chats.open", "compose.open"] }` plus
name, author, description and two options: `sky` (choice: day, dusk, night; default day) and `names` (toggle, default on).

## Scene
- Top 55 %: a sky gradient (light blue to pale blue by day, orange at dusk, deep navy at night), a round sun or moon
  top right with a soft glow, two white clouds drifting left to right slowly (60 s and 80 s).
- Bottom: two rounded green hills (a lighter far one, a darker near one). The flock stands on the hills, from 48 % of
  the height down to 80 px above the bottom (the desktop's Settings row sits bottom left).
- Top left, 16 px in, 64 px clear on the right (the shell's Settings cog sits top right on a phone): "Pasture" and one count line
  ("12 sheep · 3 working · 1 need you").
- Bottom centre: a cream pill button "+ New chat" that calls `compose.open()`.
- No chats: "No chats yet. Start one and a lamb appears."

## Sheep
- Drawn as inline SVG (76 x 56): a white fluffy body of overlapping circles, a dark brown head and ear on the left,
  four dark legs, a white eye dot. The chat title sits under it in 11 px, one line, ellipsis (hidden when `names` is off).
- Each chat keeps a random spot for the session, so sheep don't jump around on updates; lower sheep draw in front.
- Status from `chats.list`: `working` trots and wanders to a new spot every 2.8 s (2.6 s ease); `needs-you` hops
  up and down (0.7 s) with a red "!" above; `ready` and unread grazes (head down); `ready` and read, or `snoozed`,
  sleeps (lies flat, eyes shut, a "z z" floating up).
- Tap a sheep: `chats.open(id)`. Wizard opens the real thread over the Look; the Look never sees messages.
- `chats.watch` keeps the flock current. At most 30 sheep (the newest chats).
- Respect `prefers-reduced-motion`: no drifting, trotting or hopping.

## Start
Load options (`options.get`, then `options.watch`) and the chat list, paint, then call `ready()` (within 5 s).
