# Catppuccin: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a cosy, calm list of chats as soft rounded
pastel cards, in a dark or a light flavor. Only the idea of a soft pastel palette is borrowed: every colour here is
our own and no code from any theme is used. Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`;
`index.html` loads `../look-api.js` then `look.js` and carries the Look CSP meta tag. wizard-os issue 1743.

## look.json
`{ "look": 1, "id": "catppuccin", "name": "Catppuccin", "api": "wizard.look/1", "entry": "index.html", "preview":
"preview.png", "shells": ["desktop", "phone"], "theme": { "bg": "#1d1e2c", "ink": "#e6e3f5", "accent": "#cba8f4" },
"permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus author
Wizard, a description and one option `flavor` (label Flavor, choice dark / light, default dark), set on
`body[data-flavor]`.

## Windows
Rounded and soft: rounded type, 22 px corners, a 1 px blue-grey edge, a soft shadow, plain title bars, round bubbles
(the owner's mauve with dark ink, the agent's card blue-grey with pale ink). Desktop: a centre card; phone: a sheet.
`"windows": {"fontFallback": "rounded", "radius": 22, "border": {"width": 1, "color": "#3a3d55", "style": "solid"},
"shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#cba8f4", "ink": "#1d1e2c"},
"agent": {"bg": "#272939", "ink": "#e6e3f5"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## Palette (CSS custom properties, switched by flavor)
- Dark: base `#1d1e2c`, card `#272939`, card2 `#2f3145`, line `#3a3d55`, ink `#e6e3f5`, sub `#b4b1cb`; pastels rose
  `#f3d6d0`, flamingo `#f2bcc6`, mauve `#cba8f4`, peach `#f7bb8e`, green `#a9dda2`, teal `#94dacd`, sky `#92d2ec`,
  lavender `#adb8f7`; text on a pastel fill `#1d1e2c`.
- Light: cream base `#f8f3ea`, card `#fffdf8`, card2 `#f3ede3`, line `#e6ddd0`, ink `#3a3450`, sub `#5f5974`; the same
  eight names in deeper tones so dots pass 3:1 and coloured text 4.5:1 on cream: rose `#b8645a`, flamingo `#bd5370`,
  mauve `#8150c2`, peach `#a3540f`, green `#34772d`, teal `#23806f`, sky `#2b77a3`, lavender `#5865cf`; text on a fill
  white.
- Needs you = peach, Working = sky, Ready = green. Two faint glows (mauve top left, sky top right) over the base.

## Scene
- Rounded system type. A centred page up to 1120 px wide.
- Header (56 px clear on the right for the cog): a small four-colour pastel disc and "Your chats" in 26-30 px bold,
  then a count line "2 waiting for you · 2 in progress".
- The Write box: a wide pill card (max 640 px) reading "Write to Wizard…" with a mauve "Write" pill at the right end;
  the whole box is one button with `data-compose`: `compose.open()`.
- App pills, wrapping: a card-coloured pill with a 2 px border in a pastel picked by the app id's hash, the round
  icon, the name in bold, and a pastel badge when `badge` is set. Tap: `apps.open(id, tapped element)`.
- Three groups, "Needs you", "Working", "Ready", each heading with its state dot and a count chip; a group with no
  chats hides. Phone: stacked, cards fill the width; 760 px and up: three columns side by side.
- No chats at all: "No chats yet. Tap Write to start a cosy one."
- `prefers-reduced-motion`: no animation or hover lift.

## Cards (one `<button data-id>` per chat, at most 48, newest first)
- 22 px corners, a soft shadow and a 1 px inner line; a 14 px dot in one of the eight pastels (hash of the chat id),
  the title in bold (wraps), then "Waiting for you / Working on it / New reply / Ready / Snoozed · 10 min ago".
  aria-label "<title>: needs you | working | ready | snoozed".
- `needs-you`: a 2 px peach ring round the card, the status line peach and bold.
- `working`: the dot breathes slowly (2.4 s).
- `ready` unread: the status line green and bold.
- `snoozed`: in Ready, a flat card2 background, no shadow, the title in the sub colour (never opacity).
- Hover/focus: the card lifts 2 px and its ring takes the dot's colour. Tap: `chats.open(id, tapped element)`.

## Phone menu

Under 760 px the app pills and the "Write to Wizard…" box leave the top for a fixed card-coloured bar at the bottom
(22 px top corners): the box first, the pills in one row under it. Its two bottom corners (64 x 64 px) stay free for
Wizard's own Home (left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone
menu at the bottom).

## Contrast
Checked in both flavors with the harness (light tested by making light the fallback flavor for one run): every text
passes 4.5:1 on its card or base; dots and rings are 3:1 or more.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; `ready()` after the first draw; then
`chats.watch` keeps the cards current; a one-minute repaint keeps the times right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
