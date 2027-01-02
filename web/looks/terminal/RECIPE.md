# Terminal: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a plain text terminal session, green on black.
Text only: no pictures, no icons, no canvases. Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`,
and `look-api.js` (the shell's client: `../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "terminal", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#050a06", "ink": "#5cf08a", "accent": "#f2c14e" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open", "system.read", "ai.read"] }`
plus name, author, description and two options: `phosphor` labelled Phosphor (choice: green, amber; default green; amber
swaps every green for a warm amber and the yellow for coral) and `status` labelled "Server and AI line" (toggle, default on).

## Windows
Wizard's own windows opened from this Look are terminal panes: monospace type, square corners, a 1 px green edge, no
shadow, plain title bars, square bubbles (the owner's dark green with pale green text, the agent's black with green
text). On a desktop a panel on the right with the session still visible on the left; on a phone full screen.
`"windows": {"fontFallback": "mono", "radius": 0, "border": {"width": 1, "color": "#2f9e55", "style": "solid"}, "shadow": "none", "titlebar": "plain", "bubbles": {"shape": "square", "owner": {"bg": "#123d20", "ink": "#c8ffd8"}, "agent": {"bg": "#050a06", "ink": "#5cf08a"}}, "place": {"desktop": "side-right", "phone": "full"}}`

## Screen
- System monospace stack, 15 px (16 px from 760 px wide), line height 1.55. Background `#050a06`, faint scanlines
  (a fixed, click-through overlay of 1 px dark lines every 3 px).
- One column, at most 860 px wide, left aligned; padding 18 px left and 72 px right on a phone (so the shell's cog has
  its top-right 64 x 64), 36 px / 96 px on desktop, 96-110 px at the bottom (the desktop's bottom-left cog corner).
- Top (while the `status` option is on and there is a reading): the prompt and the command `status`, then one dim
  output line from `system.get` and `ai.usage`: "cpu 12% · mem 40% · disk 63% (82 GB free) · claude 34% · chatgpt 8%"
  (numbers pale green, yellow at 90% for the server and 85% for an AI plan; "--" when unknown; "claude signed out",
  "tinfoil no limit"), and under it in yellow each warning Home flags as "! Disk 92% full". Kept live with
  `system.watch` and `ai.watch`.
- Then the prompt `wizard@home:~$` (bold pale green `#c8ffd8`) and the command `chats --status`; below it one dimmer
  output line: "7 chats: 2 waiting, 2 running, 3 ready".
- Three sections with yellow (`#f2c14e`) headings `# needs you (2)`, `# working (2)`, `# ready (3)`; the count in
  dim green. Under each, one text-line button per chat, indented 2 characters: a tag, the title (ellipsis when long)
  and the age on the right ("10m", "1h", "2d").
  - `needs-you`: `[WAIT]`, black on yellow, flashing to yellow on black every 1.2 s.
  - `working`: `[RUN ]`; `ready`: `[READ]`, both pale green.
  - `snoozed`: sits under ready with `[ZZZ ]`, the whole line in darker green `#34934f` (still AA).
  - `unread`: a yellow `* ` before the title.
  - Hover or keyboard focus: a dark green bar behind the line. Tap: `chats.open(id, line)`.
  - Empty groups: "nothing waiting on you.", "no jobs running.", "nothing new to read yet."; no chats at all: "no chats
    yet. type new to start one."
- Then the prompt and `apps --open`, one text button per open app (`apps.list` rows with `open: true`), lowercase in
  brackets: `[mail 3] [calendar]`, the badge in yellow, or `no apps open.`; then the prompt and `apps --all`, every other
  app the same way (never one twice), each block alphabetical. Tap: `apps.open(id, button)`. `apps.watch` keeps both
  blocks current as apps open and close.
- Keys: ↑ / ↓ walk the lines and brackets, ← / → the brackets, Enter opens. While ⌥ is held the waiting chats show
  1-9 then 0 and `new` shows ⌥N; ⌥ + that number opens the chat (the Look calls preventDefault so the key stays its
  own). Every other ⌥ key is Wizard's (look-api.js sends it to the shell).
- Last: the prompt and an underlined `new` (the compose button, `data-compose`: `compose.open()`), followed by a solid
  block cursor blinking once a second.
- `prefers-reduced-motion`: no blinking.

## Phone menu

Under 760 px the app list and the `new` prompt leave the end of the page for a fixed bar at the bottom: the prompt
centred, the apps in one row under it. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home (left) and
Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Contrast
Ink `#5cf08a`, highlight `#c8ffd8`, dim `#3fae62` (~6.8:1), snoozed `#34934f` (~5:1) and yellow `#f2c14e` are all
above 4.5:1 on `#050a06`; dimming is done with colour, never opacity.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()`; then `chats.watch` and `apps.watch`
keeps the lines current (at most 48, newest first, each line node kept between paints).

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
