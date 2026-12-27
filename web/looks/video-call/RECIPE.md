# Video Call: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): the owner's chats as participants in a dark
video-call gallery. Working chats are speaking, chats that need him raise a hand, ready ones sit muted. Apps and
New chat are round buttons in the call controls. All drawn in CSS and inline SVG, no pictures. Files: `look.json`,
`index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (`../look-api.js` for a built-in Look, a copy in
the folder for an owner's Look). Built for humanitylabs-org/morning-report#48.

## look.json
`{ "look": 1, "id": "video-call", "name": "Video Call", "author": "Wizard", "api": "wizard.look/1", "entry":
"index.html", "preview": "preview.png", "shells": ["desktop", "phone"], "theme": { "bg": "#0f1115", "ink": "#f2f4f7",
"accent": "#3ccf7a" }, "permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open",
"compose.open"] }` plus a one-line description. No options. Contrast: ink on bg 17.2:1, accent on bg 9.4:1.

## Windows
Wizard's windows feel like the call's side panel: sans type, 14 px corners, a thin dark edge, soft shadow, plain title
bars, round bubbles (the owner's green with dark ink, the agent's dark slate with light ink). Desktop: a panel on the
right beside the gallery; phone: a sheet.
`"windows": {"fontFallback": "sans", "radius": 14, "border": {"width": 1, "color": "#2c323d", "style": "solid"},
"shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#3ccf7a", "ink": "#0f1115"},
"agent": {"bg": "#232833", "ink": "#f2f4f7"}}, "place": {"desktop": "side-right", "phone": "sheet"}}`

## Page
- Near-black page `#0f1115`, system sans type, light ink `#f2f4f7`, soft text `#b9c0cc`.
- Top bar (sticky, 64 px, a hairline under it, 72-80 px clear on the right for the cog): a pulsing green "live" dot,
  "Wizard call" (20 px bold), and "8 participants · 03:12": the timer counts mm:ss (h:mm:ss after an hour) since load.
- Three groups with small bold headings and counts: "Hands raised" (amber dot, `#g-hands`, needs-you), "Speaking"
  (green dot, `#g-talking`, working), "In the call" (`#g-done`, ready and snoozed). Phone: 2 tiles per row, 4:3.
  560 px+: `auto-fill minmax(220px)`; 760 px+: tiles 16:10, Speaking `minmax(300px)` (360 px from 1200 px) so the
  speakers are biggest, In the call `minmax(200px)`. Empty groups show a dashed line ("No hands raised…"); no chats:
  "The call is empty. Tap New chat to invite someone in."
- Each tile (`button.tile[data-id]`, 14 px corners, dark `#1b1f27`): a soft two-tone gradient background and a round
  face with the title's big initial in dark ink, colours from a palette of ten hues picked by a mixed hash of the id.
  A time chip top-left ("9 min ago", dark chip). Name tag bottom-left: dark chip `rgb(8 10 14 / .78)` with the title
  (ellipsis), a small icon before it and a green dot after it when unread.
  - Speaking (working): a 3 px green ring with a pulsing inner glow, the face gently pulsing, and three green sound
    bars bouncing in the tag.
  - Raised hand (needs-you): a 3 px amber outline and glow, and an amber pill top-right with a drawn SVG hand
    (light amber with an amber outline, in a dark circle) waving every few seconds, and the label "Raised hand" in
    dark ink. On a phone the time chip hides on these tiles to make room.
  - Muted (ready): a red-pink crossed-out microphone in the tag; snoozed faces are greyed.
  Tap a tile: `chats.open(id, tile)`. At most 60, repainted each minute, focus kept (the `made` Map).
- Call controls (fixed bottom, `#181b22`, 22 px corners): a round green 50 px "+" button labelled "New chat" (`#new`,
  `compose.open()`), a divider, then the apps as round 50 px buttons (`.app[data-app]`, title = name) with the
  initial under the icon image (hidden on error) and the name in 12 px below; badges white on `#c0262d`. Phone: the
  bar spans the bottom above the safe area and the apps scroll sideways inside it. Desktop: centred, at least 216 px
  from the left so the shell's bottom-left 200 x 64 stays free.
- Reduced motion: no ring pulse, bars, wave or live pulse.

## Phone menu

Under 760 px the call controls run edge to edge at the bottom (22 px top corners), with 64 px clear at each side: "New
chat" first, then the apps scrolling sideways. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home
(left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Start
`Promise.all([chats.list → paint, apps.list → controls]).finally(ready)`, then `chats.watch` keeps the tiles current;
the timer ticks every second.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
