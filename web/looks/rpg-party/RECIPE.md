# RPG Party: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): the owner's chats as a pixel adventuring party
out on a dusk overworld (open sky and hills, not an indoor hall). All art is drawn here: one low-res canvas for the
world, 16 x 16 canvases for the heroes, CSS for plates and bars. Files: `look.json`, `index.html`, `look.css`,
`look.js`, `preview.png`, and `look-api.js` (the shell's client: `../look-api.js` for a built-in Look, a copy in the
folder for an owner's Look).

## look.json
`{ "look": 1, "id": "rpg-party", "api": "wizard.look/1", "entry": "index.html", "preview": "preview.png",
"shells": ["desktop", "phone"], "theme": { "bg": "#241338", "ink": "#fbeedd", "accent": "#ff9a3d" }, "permissions":
["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }` plus name, author, description
and one option `hour` labelled Hour (choice: dusk, night; default dusk; night turns the sky deep blue-violet and the
sun into a pale moon).

## Windows
Wizard's own windows opened from this Look are game dialog boxes: monospace type, 2 px corners, a 3 px orange edge, a
hard pixel shadow, title bars filled with the accent, square bubbles (the owner's orange with dark purple text, the
agent's plum `#3a2358` with cream text). A centred card with the overworld around it on a desktop, a sheet on a phone.
`"windows": {"fontFallback": "mono", "radius": 2, "border": {"width": 3, "color": "#ff9a3d", "style": "solid"}, "shadow": "pixel", "titlebar": "banner", "bubbles": {"shape": "square", "owner": {"bg": "#ff9a3d", "ink": "#241338"}, "agent": {"bg": "#3a2358", "ink": "#fbeedd"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## World (fixed canvas behind everything, a quarter of the window's pixels, `image-rendering: pixelated`)
- Sky: a stepped gradient (4-canvas-pixel bands) over the top 70 % from deep purple `rgb(42,22,80)` through plum and
  rose to orange `rgb(255,138,61)` at the horizon; a few 1-pixel stars in the top 28 %.
- A big round pixel sun (`#ffd27a`) at 70 % across, 60 % down, half behind the hills.
- Three hill layers drawn as 2-pixel columns along sine waves: far `#7a3062`, middle `#4a2152`, near `#2a1634`;
  a few dark green pixel pines on the near hills; a dotted brown path near the bottom.
- Redrawn on resize and when the `hour` option changes. Page background colour `#241338` underneath.

## Screen
- System monospace stack. Top: a plate "THE PARTY" (orange caps on `#1a0e2c` with a violet 2 px edge and a hard drop
  shadow) and a count plate "7 heroes · 2 questing · 2 calling"; 72 px clear on the right for the shell's cog.
- Three zones, translucent dark panels with a thin violet edge, each with a plate heading: "! NEEDS YOU" (yellow),
  "» ON A QUEST" (sky blue), "▲ AT CAMP" (green, with an animated 16 x 16 campfire top right). Phone: stacked and the
  page scrolls; 760 px and wider: three columns standing on the hills (aligned to the bottom).
- Heroes sit in a grid (min 96 px a column; 116 px and 80 px sprites from 1100 px).
- Bottom: the inventory bar, a dark plate with one bevelled slot per app from `apps.list` (icon 28 px, name 10 px,
  a yellow badge corner when `badge` is set; tap: `apps.open(id, slot)`), then a chunky orange "+ RECRUIT" button
  (`data-compose`: `compose.open()`). Phone: full width at the bottom; desktop: a floating bar from 216 px to 64 px
  from the edges, 12 px up, so the shell's bottom-left cog corner stays clear.
- Empty zones: "Nobody is calling for you.", "Nobody is out questing.", "The camp is empty."; no chats at all: "No
  heroes yet. Recruit one to start an adventure."

## Heroes (16 x 16 canvas at 64 px)
- Class from a hash of the chat id: knight (steel helm and red plume, sword), mage (pointed purple hat, staff with a
  cyan orb), ranger (green hood, bow), rogue (dark hood, red mask, dagger), cleric (white robe, gold trim, mace), bard
  (red cap with a yellow feather, lute); skin tone from the hash too; a soft shadow under the feet.
- Under the sprite a name plate (dark `#1a0e2c`, violet edge, orange on hover/focus): the title (bold, ellipsis, a
  yellow "★" when unread), a status word, and a 7 px bar.
  - `working`: "on a quest"; legs step every 260 ms and the hero marches 10 px back and forth; the energy bar is
    blue and charges up to a hash-picked 55-95 %.
  - `needs-you`: "needs you!" in yellow; a yellow "!" box bobbing above the head; the bar at 28 % flashing red and
    orange.
  - `ready`: sitting at camp, "resting", a full green bar.
  - `snoozed`: at camp, sitting with closed eyes, the sprite darkened, "z z" drifting up, "asleep", a grey bar.
- Tap: `chats.open(id, hero)`; Wizard opens the real thread over the Look. At most 48 heroes, newest first.

## Phone menu

Under 760 px the bag (inventory and "+ Recruit") keeps its fixed bar at the bottom, 64 px clear at each side. Its two
bottom corners (64 x 64 px) stay free for Wizard's own Home (left) and Settings (right), and nothing the owner needs
is left at the top (LOOKS.md, the phone menu at the bottom).

## Contrast
Every text sits on a solid dark plate: cream `#fbeedd`, lilac `#cdb8e6`, yellow `#ffd23f`, orange, blue and green
headings are all at least 4.5:1 on `#1a0e2c`; the Recruit button and yellow badges use dark `#241338` text.
`prefers-reduced-motion`: no animation and no sprite stepping.

## Start
Load `options.get` (and `options.watch`), `chats.list`, `apps.list`; paint; call `ready()`; then `chats.watch`
keeps the party current (hero nodes are kept between paints).

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
