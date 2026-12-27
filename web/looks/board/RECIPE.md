# Board: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a calm task board where the owner's chats
are cards in three columns (humanitylabs-org/morning-report#48). No characters, almost no motion. Files: `look.json`,
`index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client: `../look-api.js` for a
built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "board", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#eef1f6", "ink": "#1b2330", "accent": "#2453c9" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name "Board", author
"Wizard", a one-sentence description and one option `density` labelled Card spacing (choice: comfy, compact; default
comfy: 14 px or 9 px card padding). Ratios: ink on bg 13.9:1, accent on bg 5.9:1, white on accent 6.7:1.

## Windows
look.json `windows` (LOOKS.md, Windows): Wizard's own windows opened from this Look are clean cards: the ordinary
sans type, 10 px corners, a 1 px grey-blue edge, a soft shadow, title bars with a blue tab line, round bubbles (the
owner's deep blue with white, the agent's white with dark ink). On a desktop a panel on the right with the board
beside it; on a phone a sheet rising from the bottom.
`"windows": {"fontFallback": "sans", "radius": 10, "border": {"width": 1, "color": "#c9d1de", "style": "solid"}, "shadow": "soft", "titlebar": "tab", "bubbles": {"shape": "round", "owner": {"bg": "#2453c9", "ink": "#ffffff"}, "agent": {"bg": "#ffffff", "ink": "#1b2330"}}, "place": {"desktop": "side-right", "phone": "sheet"}}`

## Page
- System sans-serif, 15 px base, ink #1b2330 on a soft grey-blue page #eef1f6; soft text #545f72 (6.4:1 on white,
  5.7:1 on the page). Accent deep blue #2453c9, needs-you red #b42318, ready green #1f7a4d, snoozed grey #6b7487.
- Top bar, 64 px clear on the right (76 px on a desktop) for the shell's cog: "Board" (26 px, 30 px from 1200 px,
  heavy), a count line under it ("8 chats · 2 need you · 2 working", or "No chats yet"), a "+ New chat" button
  (`#new`: blue, white bold text, 10 px corners, soft blue shadow; `compose.open()`) on the right, and the apps as
  small pill chips that wrap (`button.app[data-app]`: white, 1 px #c9d1de edge, a 24 px pale-blue circle with the
  app's initial in blue and the icon `img alt=""` over it, hidden when missing or broken; the name; a red badge with
  white text). Tap a chip: `apps.open(id, chip)`.
- Three columns `#col-needs` "Needs you", `#col-working` "Working", `#col-done` "Ready": paper-white, 1 px #c9d1de
  edge, 12 px corners; a header with a small square marker (red, blue, green), the name in bold and a grey count
  pill on the right, a hairline under it. Empty columns say "Nothing needs you. Nice.", "Nothing in progress.",
  "Nothing new to read." No chats at all: a dashed note "No chats yet. Tap New chat to start one."
- Cards (`button.card[data-id]`): white, 1 px edge, a 4 px left edge (red for needs you on a faint warm white,
  blue for working, green for done, grey for snoozed), 9 px corners; the title (semibold, heavy when unread, at most
  two lines) and one line: a small dot and the state ("Waiting for your answer" in red bold, "Working on it" in blue
  bold with a slowly pulsing dot, "New reply", "Ready", "Snoozed" with a hollow dot) then " · 5 min ago". Unread: a
  blue dot top right. Hover lifts the card 1 px. Tap: `chats.open(id, card)`. At most 60, newest first.
- Phone (under 760 px): the columns stack, the page scrolls. 760 px and wider: the page doesn't scroll; three equal
  columns side by side fill the height down to 72 px above the bottom (the shell's cog corner stays bare), each
  scrolling its cards; between 760 and 1099 px the time drops to its own line under the state.
- `prefers-reduced-motion`: no pulse, no lift.

## Phone menu

Under 760 px the app chips leave the top bar for a fixed white bar at the bottom: the chips in one row that scrolls
sideways, "+ New chat" centred above them. The page leaves 128 px at its foot. Its two bottom corners (64 x 64 px)
stay free for Wizard's own Home (left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md,
the phone menu at the bottom).

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint (one button per chat kept in a Map so
focus survives repaints); call `ready()` within 5 s via `Promise.all(...).finally()`; then `chats.watch` keeps the
board current and a repaint every minute keeps the times right.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
