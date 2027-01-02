# Chat markers

Machine lines an agent writes into a reply. Wizard hides every one of them from the message text, Copy/Share, the
Chats list preview (`web/live.js` `clean`) and the streaming answer (`web/core/chats.js` `streamAnswer`). Parsing lives
in `web/core/chat-kit.js` (`cleanText` and the per-marker readers).

| Marker | Who writes it | What Wizard does |
|---|---|---|
| `[WIZARD_STATUS_V1]{…}[/WIZARD_STATUS_V1]` | agent, last line of a final reply | chat list state, ask, subject, title (served by the Agent Service) |
| `[WIZARD_FILES_V1]…` / `[WIZARD_FILE_CHIPS_V1]…` | Wizard, on the owner's message | attachment chips |
| `[WIZARD_CLOSE_AND_FILE_V1]…` | Wizard | close-and-file instruction, hidden |
| `[WIZARD_IMAGE_INTENT_V1]…` | Wizard | image intent, hidden |
| `[WIZARD_REPLY_V1]` / `[WIZARD_REPLY_TO_V1]` | Wizard | Notifications Reply card / the quote of Reply on a message. With `wizard/reply-any-message` on (wizard-ux issue 3475) the quote also carries a plain sentence for the agent, in every agent's chats |
| `[WIZARD_TWEAK_V1]{"id":"<tweak id>"}[/WIZARD_TWEAK_V1]` | agent, on its own line | a live tweak switch in the message (below) |
| `[WIZARD_ACTION_V1]{"app":"<app id>","id":"<item id>"}[/WIZARD_ACTION_V1]` | agent, on its own line (an app's propose tool gives it) | an app's proposed action as a card: Approve, Edit, Open in app (below) |
| `[WIZARD_BUTTONS_V1]{"group":"<ask>","buttons":[{"id","label"}]}[/WIZARD_BUTTONS_V1]` | agent, on its own line | tap-to-answer buttons in place (below); elsewhere its labels as text, `[Done]` |
| `[WIZARD_TAPS_V1]{"taps":[{"thread","message","group","button","label"}]}[/WIZARD_TAPS_V1]` | Wizard, on the owner's tap message | a quiet machine line per tap (its readable `Tapped …` lines stay) |

## WIZARD_TWEAK_V1: a tweak toggle in the chat

When an agent ships an off-by-default tweak, it puts the tweak's switch in its reply so the owner can turn it on right
there instead of going to Settings › Look:

```
The new Sent rows are live. They start off; switch them on here:

[WIZARD_TWEAK_V1]{"id":"wizard/feature-counts-privacy"}[/WIZARD_TWEAK_V1]
```

- Several at once: `{"ids":["wizard/feature-counts-privacy","miguel/ai-apps"]}` (max 8). Ids are catalogue ids
  (`web/tweaks/catalog.json`, `author/name`) or the core features' ids (`web/core/core-features.json`); anything else
  is dropped silently.
- Wizard draws Settings › Look's own switch row (`WosSettings.tweakCard`, same `tweakSwitches` markup, name, "by" line,
  description) on an opaque card, bound to `WosExperience`: a tap flips it on that frame and calls
  `WosExperience.toggle(id)`, the one path Settings uses; every card and Look repaint on `wos:experience`. A failure
  reverts to the real state with the same toast.
- A message is history: the card always shows the tweak's current state, never the state when it was sent.
- Not installed on this Wizard: a quiet line, "This tweak isn't installed on this Wizard". A tweak whose manifest
  `shells` leaves out this shell shows disabled, labelled "Phone only" / "Desktop only".
- Works for experiment tweaks and the release-wide settings (e.g. `wizard/unified-inbox`, Notifications in Chats, built
  into the shell since wizard-ux issue 1352).
- App feature switches (wizard-ux issue 1560, on for everyone): an id
  `<app id>:<switch id>` (the `wizard.app-switches/1` catalog, wizard-os docs/APP_SWITCHES.md) draws the same switch
  row, mixed freely with tweak ids in `ids`. Name, description and current state come from the App Manager's one
  catalog (`/wizard-os-home/store-install/_feature-switches`, read when a card paints, at most every 15 s, and when the
  page shows again); a tap POSTs `{"id","on"}` there with `X-Wizard-Store: 1`, the owner-proof path the Tracker's Try it
  uses, so the app's own `/api/switches` changes. An installed app that doesn't have the switch yet is greyed with
  "Update <app> first" and an Update button (opens that app in the App Store); an app that isn't installed, or declares
  no switches, stays hidden.
- Tests: `tests/chat-tweak-card.test.mjs`; browser: `tests/qa-chat-tweak-card.cjs`, `tests/qa-chat-app-switch-card.cjs`.

## WIZARD_ACTION_V1: an app's proposed action in the chat

wizard-ux issue 1463, on for everyone (switch `wizard/action-cards` removed); contract wizard-os `spec/APP_ACTIONS.md`
(`wizard.app-actions/1`). An app's agent tool keeps a prepared action pending in the app (a Messenger draft, a mail
reply, a calendar event) and hands the agent one marker line naming the app and the item. `web/core/action-cards.js`
(`WosActionCards`) draws a card from the app's own answer at `<app url>api/actions/<id>` (title, body, fields, state,
open path): **Approve** (the app's own word, e.g. Send), **Edit** (editable fields become text boxes; Approve then
sends the edited words), **Open in app** (that item's page inside the app) and a quiet **Reject**. A decision is a
`POST` to the same path with `X-Wizard-Action: 1`. The marker carries no text or route, so the card and what Approve
does always come from the app. A message is history: the card shows the item's current state. The marker is always
hidden from the text. Look: `web/core/action-cards.css`.

- Tests: `tests/action-cards.test.mjs`; browser: `tests/qa-chat-action-cards.cjs`.
- App `secret-drop`: a credential request (`WosSecretRequest`,
  `web/core/secret-request.js`, secret-drop issue 3). Drawn only for an id the Agent Service made (its
  `docs/secret-requests.md`); the value is encrypted in the browser and never enters a message, draft or storage.
  Tests: `tests/secret-request-card.test.mjs`; browser: `tests/qa-chat-secret-request.cjs`.
- App `repair` while the switch `wizard/access-levels` is on: one repair a Machine Access agent asked for
  (`WosAccessLevels.card`, `web/core/access-levels.js`, wizard-agent-service issue 1089). It runs only after the
  owner's Approve. Tests: `tests/access-levels.test.mjs`; browser: `tests/qa-access-levels.cjs`.

## WIZARD_BUTTONS_V1: tap-to-answer buttons in a reply

wizard-ux issue 1889, on for everyone (switch `wizard/reply-buttons` removed; the Agent Service tells every agent about
the marker, `server/reply-buttons.mjs`). An agent asks in its
normal text and puts one line per ask where the buttons belong:

```
**Ship desks?** I tried both layouts.
[WIZARD_BUTTONS_V1]{"group":"Ship desks","buttons":[{"id":"go","label":"Go for it"},{"id":"drop","label":"Drop this"}]}[/WIZARD_BUTTONS_V1]
```

- `group`: the ask, 1-60 characters, unique in the reply (it names the ask in the tap line). 1 to 6 buttons, ids
  `[A-Za-z0-9._-]`, labels up to 40 characters; up to 12 groups per reply. Parsed by `WosChat.buttonGroups`
  (core/chat-kit.js), drawn in place by `WosActionCards.replyHtml` (core/action-cards.js); no card, plain buttons.
- The rows of one reply are one form (wizard-ux issue 2334). A tap marks the button picked on the tap frame (the
  group's others dim); a tap on another button of the same group changes the pick. While another group of that reply
  is still unanswered nothing is sent: no timer, no Working, and leaving or reloading sends nothing. The unsent picks
  are kept on that device per thread, like a typed draft, and the reply shows `N of M answered · sends when all are
  answered, or with your next message`. The tap that answers the last open group (or a one-group reply's only tap)
  sends every waiting pick at once as ONE ordinary owner message through the thread's own send path (the durable
  outbox, routed agents, steering a running reply): `Tapped <label> · <group>` lines plus a `[WIZARD_TAPS_V1]` line
  naming each tap, the final pick per group. A typed message sent in that thread while picks wait carries them in the
  same message, above the typed words (`WosActionCards.replyTake`). Stop on the thread drops unsent picks.
  The thread draws the taps as a quiet machine line (typed words beside them as the owner's bubble). Once sent, the
  picked state is read back from the thread's history, so a reload and every other device show it; a group can be
  changed until the agent has replied after its tap. Buttons with an `action` (issue 1973) still act on tap.
- Send N of M (wizard-ux issue 2413, on for everyone): while picks of a reply with several groups wait, a
  `Send N of M` button sits under its last row. It sends that reply's picks so far as the same one message
  (Tapped lines + one `[WIZARD_TAPS_V1]` line); its unanswered groups stay open, and the reply is marked skipped on
  that device, so a later answer there goes at once as its own message.
- Set a reminder (wizard-ux issue 3230, on for everyone): a plain button labelled `Set a reminder` (or
  `Remind me`) is not sent. It opens Snooze's date and time picker as a reminder
  (`WosBoomerang.remind`): the group is the reminder text, Later today and Tomorrow fill the fields, and Set reminder
  posts one `kind: "remind"` schedule for the thread. The row then shows `Reminder set · <time>` (kept on that device)
  and counts as answered. Cancel sends nothing. Tests: `tests/reply-reminder-picker.test.mjs`,
  `tests/qa-reply-reminder-picker.cjs`.
- Recommended option (wizard-ux issue 3231): a button may carry `"primary": true`. Only when exactly one button of the
  group has it, `buttonGroups` keeps it as `pri` and the row draws it with class `pri`; never by position. On for
  everyone (switch `wizard/accent-reply-buttons` removed): it fills in the skin's accent and outlines the rest; taps,
  the text fallback and older replies are unchanged. Browser: `tests/qa-accent-reply-buttons.cjs`.
- Stacked questions as radio lists (wizard-ux issue 3255, on for everyone, switch removed, phone shell only): in a
  reply with two or more ordinary questions (no `primary`, no `action`, no Set a reminder), each one with three or
  more buttons is drawn as an indented single-select list (`radiogroup`); its caption is left out when the text
  above already asks it. Picks, sending and payloads are the same. Tests: `tests/stacked-question-lists.test.mjs`,
  `tests/qa-stacked-question-lists.cjs`.
- Copy, the Chats list preview and any client that can't draw them: the labels as text (`[Go for it]
  [Drop this]`), so the owner can type one.
- Tests: `tests/reply-buttons.test.mjs`; browser: `tests/qa-chat-reply-buttons.cjs`, `tests/qa-reply-buttons-form.cjs`,
  `tests/qa-reply-send-some.cjs` (Send N of M: `tests/reply-send-some.test.mjs`).
