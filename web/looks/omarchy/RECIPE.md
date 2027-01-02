# Omarchy: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): a tiling desktop. Only the idea of a tiling
window manager is used (square panes, thin gaps, workspaces, a slim bar); no code, assets or palettes from any project.
Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's client:
`../look-api.js` for a built-in Look, a copy in the folder for an owner's Look).

## look.json
`{ "look": 1, "id": "omarchy", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png", "shells":
["desktop", "phone"], "theme": { "bg": "#0f1115", "ink": "#e3e6ec", "accent": "#7ad7a8" }, "permissions": ["chats.list",
"chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description and one option
`gaps` (choice: thin, none; default thin; none sets every gap to 0 so the panes touch).

## Windows
Wizard's own windows opened from this Look are square panes too: mono type, radius 0, a 2 px mint (#7ad7a8) edge, no
shadow, a plain title bar, square bubbles (the owner's mint with dark ink, the agent's #1b1f27 with light ink). Desktop:
a panel on the right with the desk beside it; phone: full screen.

## Scene
- Monospace type (ui-monospace, SF Mono, JetBrains Mono, Menlo, Consolas). Background #0f1115, panes #171a21 with a
  1 px #2c323d edge and radius 0 everywhere. Gap 6 px (option `gaps`).
- A sticky bar, 40 px (56 px on a phone), #0b0c10 with a bottom line: "wizard" in mint bold (hidden on a phone), three
  workspace buttons `1 n`, `2 n`, `3 n` (number bold, count dim; workspace 1 gets an amber edge and amber count when
  something needs you), and a clock on the right (HH:MM, dim, updated every 30 s). The bar keeps 72 px clear on the
  right for the shell's Settings cog. Tapping a workspace scrolls to it.
- The apps, one square button each (`apps.list`): 72 x 72 on phone and narrow windows in a row under the bar (on a
  phone it starts at 64 px, so the cog's corner stays free), the icon (28 px, square) over the name in 11 px; a badge is
  an amber square top right. From 1100 px wide the apps are a fixed 200 px column on the left (44 px rows: icon and
  name side by side) that stops 72 px above the bottom (the cog's desktop corner). Tap: `apps.open(id, tapped element)`.
- A dashed mint "+ new · start a chat" pane spans the desk; tap: `compose.open()`.
- Three workspaces, each a label (a coloured number chip: 1 amber "needs you", 2 blue "working", 3 mint "ready", then a
  dim count) over a grid of panes. Phone: two columns. 760 px and wider: the three workspaces side by side as columns,
  each one pane wide. A workspace with no chats is hidden.
- A pane is one chat: a small tag `[needs you]` / `[working]` / `[ready]` / `[snoozed]` (amber, blue with a blinking
  `_`, dim; mint with a ` •` when the reply is unread), the title in 15 px (up to 3 lines), how long ago bottom right
  (`now`, `5m`, `2h`, `3d`). Needs-you panes have an amber edge; snoozed panes are a little darker with a dim title. Hover
  or keyboard focus: a 2 px mint edge (the focused tile). Tap: `chats.open(id, tapped element)`.
- No chats: "No panes open. Tap + new to start one."

## Phone menu

Under 760 px the bar (workspaces and clock), the app row and "+ new" stack at the bottom, fixed: "+ new" between the
corners, the bar above it, the apps above that. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home
(left) and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Behaviour
`options.get` / `options.watch` set `body[data-gaps]`; `chats.list` then `chats.watch` redraw (one pane per chat, kept
between redraws so keyboard focus stays; at most 48); `ready()` after the first draw. Reduced motion stops the blink.

## Contrast
Ink #e3e6ec and dim #a3abb9 on #171a21 / #0f1115, amber #f0b95a, blue #8ab4f8 and mint #7ad7a8 on the panes all pass
4.5:1; the number chips and the badge use #0f1115 / #111 ink on their colour.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
