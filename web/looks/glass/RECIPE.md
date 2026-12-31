# Glass: recipe

A whole-window Look for Wizard (Look API `wizard.look/1`, see LOOKS.md): frosted translucent glass over the owner's own
wallpaper. Chats are frosted panes in three groups, apps are pills in a frosted dock, and a round button shuffles the
wallpaper. Files: `look.json`, `index.html`, `look.css`, `look.js`, `preview.png`, and `look-api.js` (the shell's
client: `../look-api.js` for a built-in Look, a copy in the folder for an owner's Look). Built for
humanitylabs-org/morning-report#48.

## look.json
`{ "look": 1, "id": "glass", "name": "Glass", "author": "Wizard", "api": "wizard.look/1", "entry": "index.html",
"preview": "preview.png", "shells": ["desktop", "phone"], "theme": { "bg": "#0f1420", "ink": "#ffffff", "accent":
"#5ee0e6" }, "permissions": ["chats.list", "chats.watch", "chats.open", "apps.list", "apps.open", "compose.open"] }`
plus a one-line description. No options. Contrast: ink on bg 18.4:1, accent on bg 11.6:1.

## Windows
Wizard's own windows opened from Glass are glassy cards: sans type, 20 px corners, a thin slate edge, a soft shadow,
plain title bars, round bubbles (the owner's aqua with dark ink, the agent's dark slate with white ink). Desktop: a
card in the middle with the wallpaper around it; phone: a sheet rising from the bottom.
`"windows": {"fontFallback": "sans", "radius": 20, "border": {"width": 1, "color": "#5b6478", "style": "solid"},
"shadow": "soft", "titlebar": "plain", "bubbles": {"shape": "round", "owner": {"bg": "#5ee0e6", "ink": "#0f1420"},
"agent": {"bg": "#232a3a", "ink": "#ffffff"}}, "place": {"desktop": "center-card", "phone": "sheet"}}`

## Scene
- A fixed full-window wallpaper behind everything: two stacked layers that crossfade (opacity .9 s). Body background
  `#0f1420` underneath.
- Wallpaper source: `theme.get()` gives `wallpaper` (the owner's current one) and `wallpapers` (Wizard's own scenes).
  Build the list `[wallpaper, ...wallpapers]`, keep only strings starting with `http:`, `https:`, `/` or
  `data:image/`, dedupe. Preload each with `new Image()`; on load set it as the hidden layer's `background-image`
  (cover, centred) and fade it in; on error drop it and try the next. With none left (or none given), use four built-in
  CSS gradient scenes: aurora (teal and violet glows over deep blue), dusk (purple to coral with a sun glow), sea
  (sky glow over blues), meadow (sky, sun, greens).
- Every frosted element ("glass") has its own dark tint `rgb(14 16 26 / .7)` (bars and headings `.78`), a 1 px edge
  `rgb(255 255 255 / .22)`, `backdrop-filter: blur(22px) saturate(160%)`, a soft drop shadow and a faint inner top
  highlight. White text on it (soft text `#e3e7ef`) stays AA on any photo, light or dark.

## Page
- Top bar (sticky, frosted): "Glass" (22 px bold) and a count line ("8 chats · 2 need you · 2 working"), then the round
  44 px Shuffle button (`#shuffle`, aria-label "Shuffle wallpaper", a crossing-arrows SVG). Phone: full width, rounded
  bottom corners, 72 px padding on the right so the top-right 64 px stay free. 760 px and wider: a floating rounded
  card, at least 80 px clear of the right edge.
- "+ New chat" (`#new`): a frosted pill with an aqua circle holding "+"; it calls `compose.open()`.
- Three groups, each a frosted pill heading with a coloured dot and count (amber "Needs you", aqua "Working", grey
  "Ready") over a grid: `#g-needs` (needs-you), `#g-working` (working), `#g-done` (ready and snoozed). One column on a
  phone, `auto-fill minmax(300px, 1fr)` from 640 px. Each empty group shows a frosted line ("Nothing is waiting on
  you." etc.); no chats at all: "No chats yet. Tap New chat to start one."
- Each chat is a frosted pane (`button.pane[data-id]`, 20 px corners): a 44 px gradient orb with the title's initial
  (colours from a hash of the id), the title (17 px semibold, extra bold with an aqua dot when unread), and a line
  with a tag and the time ("4 min ago"). Needs-you: an amber edge and glow and an amber "Needs you" tag with dark ink.
  Working: an aqua spinning arc around the orb and an outlined "Working" tag. Ready: "New reply", "Snoozed" (greyed
  orb) or "Ready". Tap: `chats.open(id, pane)`. At most 60, repainted each minute, focus kept (the `made` Map).
- App dock (`nav#dock`, a solid dark pill, fully round: a fixed panel with text is never see-through, wizard-ux#2840): pill buttons (`.app[data-app]`) with a 32 px round icon (the app's
  initial on an aqua-to-blue gradient under the `img`, which hides on error) and the name; badges white on `#c0262d`.
  Phone: fixed along the bottom above the safe area, scrolling sideways inside itself. Desktop: bottom centre, starting
  at least 216 px from the left so the shell's bottom-left 200 x 64 stays free. Tap: `apps.open(id, button)`.
- Reduced motion: no crossfade, no spinner, no hover lift.

## Phone menu

Under 760 px the app dock sits between the bottom corners, and "+ New chat" floats as a glass pill centred above it,
fixed. The page leaves 170 px at its foot. Its two bottom corners (64 x 64 px) stay free for Wizard's own Home (left)
and Settings (right), and nothing the owner needs is left at the top (LOOKS.md, the phone menu at the bottom).

## Start
`Promise.all([theme.get → wallpaper, chats.list → paint, apps.list → dock]).finally(ready)`, then `chats.watch` keeps
the panes current.

## Sent
The main screen draws only chats in the owner's Inbox and Working ones. Chats he is done with (`place` "sent" in
`chats.list`) wait behind one button, `#wl-sent`, with their count: bottom right, clear of Wizard's own Home and
Settings. `WizardLook.sent.mount(button)` draws the button and its list and gives back `keep(rows)`: the rows for the
main screen. Tap: the list opens over the Look; a tap on a row opens that chat; Back to Inbox, Esc or Back closes it.
Colours: `--wl-bg`, `--wl-ink` and `--wl-accent` on `body`.
