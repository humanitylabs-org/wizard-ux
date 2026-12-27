# Code Editor: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a dark code editor where each of the owner's
chats is a file. Only titles and states are shown, never message text. Files: `look.json`, `index.html`, `look.css`,
`look.js`, `preview.png`, and `look-api.js` (the shell's client: `../look-api.js` for a built-in Look, a copy in the
folder for an owner's Look).

## look.json
`{ "look": 1, "id": "code-editor", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#1c1f26", "ink": "#d6dae2", "accent": "#4cc2e6" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `theme` labelled Colours (choice: midnight, forest; default midnight; forest tints the greys green and
makes the accent mint `#6fd3a0` and the status bar green `#2c6b4a`).

## Windows
Wizard's own windows opened from this Look are editor panes: monospace type, 4 px corners, a 1 px slate edge, a deep
shadow, title bars with an accent tab line, square bubbles (the owner's teal `#1f6f8b` with white text, the agent's
dark slate with light text). On a desktop a panel on the right with the Explorer still visible; on a phone full screen.
`"windows": {"fontFallback": "mono", "radius": 4, "border": {"width": 1, "color": "#353b47", "style": "solid"}, "shadow": "deep", "titlebar": "tab", "bubbles": {"shape": "square", "owner": {"bg": "#1f6f8b", "ink": "#ffffff"}, "agent": {"bg": "#262a33", "ink": "#d6dae2"}}, "place": {"desktop": "side-right", "phone": "full"}}`

## Layout
- System monospace stack, 13 px (editor 14 px on desktop). Editor `#1c1f26`, sidebar `#16181e`, activity bar
  `#111318`, 1 px lines `#2b303a`.
- Desktop (760 px and wider), a grid filling the window: activity bar (52 px; 56 px from 1100 px) | Explorer (270 px;
  320 px) | editor, with the status bar under the editor column only (so the shell's cog corner, bottom-left 200 x 64,
  stays over empty activity bar and Explorer padding, 72 px kept clear at their bottoms). The tab row keeps 64 px clear
  on the right.
- Phone: the Explorer is the full-width main view at the top, the welcome.md editor below it, then the status bar; the
  activity bar becomes a fixed bar along the bottom. The Explorer header is 64 px tall with 72 px clear on the right.

## Activity bar (apps)
One icon button per app from `apps.list` (26 px icon, slightly desaturated until hover, an accent bar on its left on
hover or focus, a small accent badge with the count when `badge` is set). Name in the tooltip and aria-label. Tap:
`apps.open(id, button)`.

## Explorer (chats)
- "EXPLORER" in small spaced caps and a "+ New file" button (`data-compose`: `compose.open()`), then "▾ WIZARD".
- Three folders, each "▾ [folder icon] needs-you/" with its count on the right: `needs-you/`, `working/`, `ready/`.
- Each chat is one file button: a little dog-eared file icon coloured by type, the file name (the title slugged to
  lowercase-with-dashes, max 28 characters, plus `.todo` for needs you, `.wip` for working, `.md` for ready and
  snoozed), the real title under it in small sans grey, and a mark on the right: an amber "!" (needs you, the name in
  pale amber too), an accent spinner (working), a green "✓" (ready), a grey "z" (snoozed, name in grey `#858d9c`).
  Unread adds an accent "●" after the name. Tap: `chats.open(id, button)`.
- Empty folders: "empty: nothing needs you", "empty: nothing running", "empty: nothing new to read"; no chats at all: "No
  files yet. Use New file to start a chat."

## Editor
One active tab "welcome.md" (accent line on top), a breadcrumb "wizard › welcome.md", and an ordered list of code lines
with line numbers (`#858d9c`, current line brighter on a faint highlight) that wrap on a phone:
```
// welcome.md: what your chats are doing right now

const chats = {
  needsYou: 2,   // waiting for your answer   (or "// all clear")
  working: 2,
  ready: 3,       // 1 snoozed
};

if (chats.needsYou) open("needs-you/");      (or: return "nothing needs you";)
// New file starts a chat |
```
Comments italic grey `#9aa2b1`, keywords violet `#d49bff`, names yellow `#f2d675`, keys blue `#79c6ff`, numbers orange
`#f4b56a`, strings green `#a6d98c`; a blinking accent caret at the end. Counts only, rebuilt on every change.

## Status bar
Teal `#1f6f8b` with white 12 px text: "⎇ main", "! 2 needs you", "↻ 2 working", "✓ 3 ready" and, on the right,
"welcome.md · UTF-8 · Wizard".

## Phone menu

Under 760 px the activity bar is the bottom bar with 64 px clear at each side, and "+ New file" sits centred above it
on the same dark bar. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home (left) and Settings (right),
and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Contrast
Every text colour above is at least 4.5:1 on its panel; dimming (snoozed) uses a darker grey, never opacity.
`prefers-reduced-motion`: no spinner, no caret blink.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()`; then `chats.watch`
keeps the tree, the welcome file and the status bar current (at most 48 files, nodes kept between paints).

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
