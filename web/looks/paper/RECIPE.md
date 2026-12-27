# Paper: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): the owner's chats printed on one calm white
sheet, like the Morning Report. Black ink, one restrained ink red, serif type, no animation and no pictures.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client:
`../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "paper", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#ffffff", "ink": "#1a1a1a", "accent": "#9b1c1c" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `type` labelled Type size (choice: regular, large; default regular: 17 px or 20 px base type).
Contrast: ink on white 17.4:1, red on white 8.0:1.

## Windows
Wizard's own windows opened from Paper (a chat, the composer, an app, Settings) are a printed card: serif type, 2 px
corners, a 1 px black edge, a soft shadow, plain title bars, square bubbles (the owner's black with white ink, the
agent's warm off-white with black ink). On a desktop a card in the middle with the sheet around it; on a phone a sheet
rising from the bottom.
`"windows": {"fontFallback": "serif", "radius": 2, "border": {"width": 1, "color": "#1a1a1a", "style": "solid"}, "shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "square", "owner": {"bg": "#1a1a1a", "ink": "#ffffff"}, "agent": {"bg": "#f4f1ea", "ink": "#1a1a1a"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## Page
- A warm grey desk (#e9e6df) and one white sheet on it: full width on a phone; from 760 px a centred sheet (900 px,
  960 px from 1100 px) 28 px from the top, with a soft two-layer shadow. Georgia (or another serif) throughout.
- Masthead, centred: a small ear line with today's date on the left (`toLocaleDateString('en-GB', { weekday: 'long',
  day: 'numeric', month: 'long', year: 'numeric' })`) and the edition line on the right ("8 chats · 2 for you"), a
  1 px black rule under it (on a phone the ear stops 52 px short of the right edge, for the Settings cog); the title
  "The Daily Wizard" large and bold (2 em phone, 3.1 em desktop); a double rule (2 px over 1 px).
- The Index: one centred line of the owner's apps (`apps.list`) as underlined words (each after its icon, 16 px, printed
  in greyscale) separated by middle dots, after
  a small-caps "Index"; a badge is a small red superscript number. Tap: `apps.open(id, tapped element)`.
- Three sections, each with a small-caps heading over a 1 px black rule: "Needs your answer" (`needs-you`, the lead:
  heading and rule in ink red, headlines 1.32 em bold, the italic line red), "In progress" (`working`), "Ready" (`ready`
  and `snoozed`). Desktop: the lead in two columns; the others in newspaper columns (2, or 3 from 1100 px) with a
  hairline rule between. Each empty section prints one italic line ("Nothing waits on you today.").
- Each chat is a story: the title as a serif headline (bold with a small dot when unread, grey when snoozed) and one
  italic line: "Waiting for your answer", "Working on it", "New reply", "Snoozed" or "Ready", then " · 5 min ago".
  A hairline under each story. Tap: `chats.open(id, tapped element)`. At most 60, newest first.
- At the bottom, centred and fixed (the button itself, nothing see-through around it): "✎ Write a note", a white button with a 1.5 px black edge and a hard 3 px black
  offset shadow. Tap: `compose.open()` (Wizard's own composer; the Look never sends).
- No chats: "Nothing printed yet. Write a note to start a chat."

## Phone menu

Under 760 px the Index of apps leaves the masthead for a fixed white bar at the bottom under a double rule, one row
scrolling sideways, with "✎ Write a note" centred above it. Its two bottom corners (64 x 64 px) stay free for Wizard's
own Home (left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the
bottom).

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()` within 5 s; then
`chats.watch` repaints. Repaint once a minute so the times and the date stay right. Keep one story element per chat
between paints so focus stays put.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
