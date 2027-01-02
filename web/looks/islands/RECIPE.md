# Islands: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): every part of the screen is its own rounded
island card floating over a calm backdrop, with generous gaps and soft shadows. Files: `look.json`, `index.html`,
`look.css`, `look.js`, `preview.png`; `index.html` loads `../look-api.js` then `look.js` and carries the Look CSP meta
tag. wizard-os issue 1743.

## look.json
`{ "look": 1, "id": "islands", "name": "Islands", "api": "wizard.look/1", "entry": "index.html", "preview":
"preview.png", "shells": ["desktop", "phone"], "theme": { "bg": "#e4ebf3", "ink": "#1d2533", "accent": "#2f62d6" },
"permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus author
Wizard, a description and one option `backdrop` (label Backdrop, choice sea / sand, default sea: a cool blue-grey
backdrop, or a warm sand one `#efe9df`; the islands stay white).

## Windows
Wizard's own windows are islands too: sans type, 28 px corners, no border, a soft shadow, plain title bars, round
bubbles (the owner's accent blue with white ink, the agent's pale row grey with dark ink). Desktop: a centre card
with the islands around it; phone: a sheet.
`"windows": {"fontFallback": "sans", "radius": 28, "border": {"width": 0, "color": "#dbe2ec", "style": "none"},
"shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#2f62d6", "ink": "#ffffff"},
"agent": {"bg": "#f1f4f9", "ink": "#1d2533"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## Palette
Backdrop sea `#e4ebf3` with a pale glow top left and a deeper `#d6e1ee` glow bottom right (fixed); island `#ffffff`;
row `#f1f4f9` (hover `#e8edf5`); line `#dbe2ec`; ink `#1d2533`; sub `#556073`; accent `#2f62d6`. States: needs you
`#b0500b` on `#fdf0e3`, working `#2f62d6` on `#e9effc`, done `#2c7a4b` on `#e6f4ec`. Island shadow
`0 10px 30px #3a4d6a1f, 0 2px 6px #3a4d6a14`.

## Scene
- System sans type. Islands: 28 px corners, white, the soft shadow, 18-22 px padding.
- Header island: a small blue pebble (with a little green one beside it) before "Islands" in 26 px heavy type, the
  count "7 chats · 2 need you" under it, and a round accent "+ New chat" button (`data-compose`, `compose.open()`).
  The header island stops 56 px short of the right edge below 1100 px so the cog's corner stays clear.
- Apps island: "Apps" and a wrap of rounded 72 px tiles (pale row grey, 20 px corners) with the icon and the name; a
  red badge when `badge` is set. Tap: `apps.open(id, tapped element)`.
- One island per group, "Needs you", "Working", "Ready": a heading with the state dot and a count chip in the state's
  colours. Groups always show; an empty one says "Nothing needs you. Calm seas." / "Nothing in progress." / "Nothing new to
  read." With no chats at all the Needs you island says "No chats yet. Tap New chat to start one."
- Layout. Phone: islands stacked with 18 px gaps. 760 px and up: two columns, 24 px gaps: header and apps full width,
  Needs you beside Working, Ready full width. 1100 px and up: three columns (320 px + two equal), 28 px gaps: header
  across the top, then apps with Ready under it in the first column and Needs you and Working in the other two.
- `prefers-reduced-motion`: no animation or hover lift.

## Chat rows (one `<button data-id>` per chat, at most 48, newest first)
- An 18 px-cornered row inside its island: the title (15 px semibold, wraps) over the age ("10 min ago"), and a
  status chip on the right. aria-label "<title>: needs you | working | ready | snoozed".
- `needs-you`: a warm peach row and a filled amber "Your turn" chip with white text.
- `working`: an outlined blue "Working" chip with a small dot that bobs gently.
- `ready`: an outlined green "Ready" chip; unread rows read "New reply · 1 h ago" in green.
- `snoozed`: (in Ready) a transparent row with a hairline edge, the title in the sub colour, a grey "Snoozed" chip.
- Hover/focus: the row darkens a touch, lifts 1 px and gets a 2 px ring in its group colour. Tap:
  `chats.open(id, tapped element)`.

## Phone menu

Under 760 px the Apps island floats at the bottom between the corners (smaller tiles, one row scrolling sideways),
with "+ New chat" centred above it on a sea-coloured bar. Its two bottom corners (64 x 64 px) stay free for Wizard's
own Home (left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the
bottom).

## Contrast
Ink and sub pass 4.5:1 on white, the row grey and the state tints; state text colours pass on their tints and on
white; white on the amber chip, the accent button and the red badge passes 4.5:1.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; `ready()` after the first draw; then
`chats.watch` keeps the islands current; a one-minute repaint keeps the ages right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
