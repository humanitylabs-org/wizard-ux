# Nord: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): an arctic, very quiet screen where the
owner's chats are calm rows on a polar-night blue with snow-white text and frost-blue accents. Only the idea of a
frosty palette is borrowed: every colour here is our own and no theme code is used. Files: `look.json`,
`index.html`, `look.css`, `look.js`, `preview.png`; `index.html` loads `../look-api.js` then `look.js` and carries
the Look CSP meta tag. wizard-os issue 1743.

## look.json
`{ "look": 1, "id": "nord", "name": "Nord", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#1f2633", "ink": "#eef3f8", "accent": "#8cc3db" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus author Wizard, a
description and one option `aurora` (toggle, label "Aurora glow", default on: two faint glows, frost blue and muted
green, at the top of the screen; off leaves the plain night).

## Windows
Plain and calm: sans type, 14 px corners, a 1 px slate edge, a soft shadow, plain title bars, round bubbles (the
owner's frost blue with night ink, the agent's slate row colour with snow ink). Desktop: a side panel on the right;
phone: a sheet.
`"windows": {"fontFallback": "sans", "radius": 14, "border": {"width": 1, "color": "#3b475d", "style": "solid"},
"shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#8cc3db", "ink": "#1f2633"},
"agent": {"bg": "#2b3547", "ink": "#eef3f8"}}, "place": {"desktop": "side-right", "phone": "sheet"}}`

## Palette
Night `#1f2633` (a fixed gradient from `#1b212d` at the top, with night as the solid colour under it), panel
`#262f3f`, hover row `#2b3547`, line `#3b475d`, snow `#eef3f8`, sub `#b6c2d2`, frost `#8cc3db`, ice `#b5dbe8`, soft
amber `#e8c589` (needs you), muted green `#a7c99a` (done).

## Scene
- System sans type; light 28 px "Chats" heading with a small glowing frost dot after it, then "2 waiting for you"
  (or "Nothing waiting for you"). 56 px clear on the right for the cog.
- Write: a full-width rounded (12 px) button with a 1 px frost edge, a faint frost tint, a thin "+" and "Write" in ice
  blue; `data-compose`, `compose.open()`.
- The frosted app row: a solid #262f3e panel with a hairline #3b475d edge (no see-through fill or blur); each app a
  64 px column with its icon (34 px, rounded, slightly desaturated) and its name, an amber badge when set. Phone: one
  row that scrolls sideways inside the panel; desktop: wraps. Tap: `apps.open(id, tapped element)`.
- Groups "NEEDS YOU", "WORKING", "DONE": small spaced caps in the sub colour with the state's dot and a count at the
  right; each group's rows sit in one rounded panel divided by hairlines. A group with no chats hides.
- Phone (below 760 px): everything stacked. 760 px and up: a sidebar (260-300 px, sticky) holding heading, Write and
  apps, the groups beside it (36 px down and 40 px in from the right, to keep the cog's corner clear). 1100 px and up:
  Needs you and Working side by side, Ready full width below.
- No chats at all: "All quiet. Nothing here yet — tap Write to begin."
- `prefers-reduced-motion`: no animation.

## Rows (one `<button data-id>` per chat, at most 48, newest first)
- A 10 px state dot, the title (16 px, wraps), below it the state in words ("Waiting for you" amber, "Working" ice,
  "New reply" green, "Ready" or "Snoozed" in sub), and the age on the right ("10 min", "2 h", "3 d"). aria-label
  "<title>: needs you | working | ready | snoozed".
- The only motion: a working dot pulses slowly (3.6 s), brightening to ice with a soft halo.
- Unread ready rows have a semibold title. Snoozed: a hollow grey ring for the dot and the title in the sub colour.
- Hover/focus: the row lightens and gets a 3 px inner edge in its group's colour. Tap: `chats.open(id, tapped element)`.

## Phone menu

Under 760 px Write and the app row leave the side panel for a fixed night-coloured bar at the bottom: Write full
width, the app row under it. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home (left) and Settings
(right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Contrast
Snow, sub, ice, amber and green all pass 4.5:1 on the night and panel blues; badges use night ink on amber. Dots are
3:1 or more.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; `ready()` after the first draw; then
`chats.watch` keeps the rows current; a one-minute repaint keeps the ages right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
