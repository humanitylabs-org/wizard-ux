# Retro 98: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a late-90s desktop homage drawn fresh in
CSS (humanitylabs-org/morning-report#48). No copied art, no product names or logos: the Start button carries a small
four-colour wizard hat drawn here. Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and
`look-api.js` (the shell's client: `../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "retro-98", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#c0c0c0", "ink": "#000000", "accent": "#000080" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name "Retro 98", author
"Wizard", a one-sentence description and one option `text` labelled Text size (choice: normal, large; default normal:
14 px or 17 px base type). Ratios: ink on bg 11.5:1, accent on bg 8.8:1.

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look are old grey dialog boxes: the
ordinary sans type, square corners, a 2 px grey edge, a hard pixel shadow, title bars filled with the navy accent,
square bubbles (the owner's navy with white text, the agent's white with black). On a desktop a centred card with the
teal desktop around it; on a phone the whole screen.
`"windows": {"fontFallback": "sans", "radius": 0, "border": {"width": 2, "color": "#808080", "style": "solid"}, "shadow": "pixel", "titlebar": "banner", "bubbles": {"shape": "square", "owner": {"bg": "#000080", "ink": "#ffffff"}, "agent": {"bg": "#ffffff", "ink": "#000000"}}, "place": {"desktop": "center-card", "phone": "full"}}`

## Scene
- Type: Tahoma, Verdana, "Segoe UI", sans-serif; 14 px body, nothing under 13 px. Teal desktop (#008080).
- Bevels everywhere: raised parts are #c0c0c0 with a 2 px border white top-left and black bottom-right plus an inner
  #808080 / #dfdfdf line; sunken fields reverse it. Pressed buttons go sunken with a fine checker.
- Taskbar (#c0c0c0, 40-44 px): phone fixed at the bottom (safe-area aware); 760 px and wider fixed at the top with
  64 px clear on the right for the shell's cog (on a phone the windows start 52 px down instead, under the cog's top
  right corner). In it: Start (`#start`, bold, the hat: a cone striped red, green,
  blue, yellow over a navy brim), a groove, a "New chat" button (`#new`, a little lined page with a pencil:
  `compose.open()`), a count line ("8 chats · 2 need you", hidden under 420 px) and a sunken tray with a speaker
  glyph and the clock (hour:minute, refreshed every 15 s).
- Start menu (`#menu`, `[hidden]` until Start is pressed; Start shows pressed and `aria-expanded`): a raised panel
  with a navy stripe on its left reading "Wizard" bottom-to-top, then "New chat" (`#new-menu`, `compose.open()`), a
  groove, and one item per app (`button.mi[data-app]`: tile + name + red badge). Rows highlight navy with white
  text. Opens above the taskbar on a phone, below it on a desktop. Escape (focus back to Start), a click outside, or
  picking an item closes it; arrow keys move between items.
- Desktop icons (`nav#icons`, `button.app.icon[data-app]`): a 36 px bevelled tile per app in a light pastel with the
  app's initial in black (the app's icon `img alt=""` laid over it, hidden when missing or broken), the name in white
  13 px on the teal under it (4.8:1), a red #c0262d badge with white text top right. Focus: navy label, dotted
  outline. Phone: a grid along the top with 64 px clear on the right; desktop: a column down the left that wraps.
- Three windows, `#w-needs` "Needs you", `#w-working` "Working", `#w-done` "Ready": raised grey frame, a 26 px title
  bar (navy #000080 to #1a3a8a gradient, white bold 14 px title, a small drawn icon on the left) with three
  decorative aria-hidden buttons `_ □ ×` on the right; a sunken white list field with a grey "Name | Time" header,
  rows, and a status bar ("2 chats · 1 unread").
- Rows (`button.row[data-id]`): an 16 px drawn icon, the title (bold when unread, ellipsis) and the short time on the
  right ("4 min", "3 h", "1 d"; "Snoozed" for snoozed). Icons: needs you a yellow warning triangle with a black "!",
  working a navy hourglass with sand that flips every 2.4 s, done a lined page (a green dot when the reply is unread),
  snoozed a small clock face. Focus or press: navy row, white text. `aria-label` "title: state, time" with the states
  "Waiting for your answer", "Working on it", "New reply", "Snoozed", "Ready". Tap: `chats.open(id, row)`.
- Empty windows say "Nothing needs you right now.", "Nothing is working at the moment.", "Nothing new to read." at
  the top of the field. No chats at all: a raised note with a blue "i" above the windows: "No chats yet. Click New
  chat to start one."
- Phone (under 760 px): windows stacked full width with a little gap, the page scrolls; 60 px clear at the bottom
  for the taskbar. Desktop: the page doesn't scroll; icons column + three tiled windows side by side, gently
  staggered down (0, 28, 56 px) with a 4 px hard shadow, sized to their rows (list at least 196 px, 300 px from
  1200 px) and scrolling inside when long; the bottom 72 px stays bare teal (the shell's cog corner).
- `prefers-reduced-motion`: the hourglass stays still.

## Phone menu

Under 760 px the taskbar is 56 px tall at the bottom with 64 px clear at each side (Start, New chat, the clock), and
the desktop icons become a quick-launch row on teal right above it, scrolling sideways. The Start menu opens above
them. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home (left) and Settings (right), and nothing the
owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint (at most 60 rows, one button per chat
kept in a Map so focus survives repaints); call `ready()` within 5 s via `Promise.all(...).finally()`; then
`chats.watch` keeps the windows current and a repaint every minute keeps the times right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
