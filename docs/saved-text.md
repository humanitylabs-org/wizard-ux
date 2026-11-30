# Saved text (`wizard.saved-text/1`)

The text selection menu's **Save** (wizard-ux issue 2186, switch `wizard/reply-shortcuts`) sends the exact words a
person selected in a chat, never reworded, to an installed app of their choice. Any Wizard app can take them by
answering two calls under its own address (the same place as its `api/switches`):

```
GET  <app>/api/saved-text   →  200 {"schema": "wizard.saved-text/1", "name": "<what the owner calls it>"}
POST <app>/api/saved-text   ←  {"text": "<the exact words>",
                                "source": {"app": "chats", "url": "<link back to the thread>", "thread": "<session id>",
                                           "title": "<thread title>", "agent": "<agent name>", "agentId": "<agent id>"}}
                            →  200 {"ok": true, "id": "<what was saved>"}
```

- `text` is what the person selected, as they see it (list numbers kept). Keep it exactly; do not summarise or add.
- `source` fields are each optional. `url` opens the thread in Wizard (`<shell>?session=<id>`). Store it so the saved
  item links back.
- The shell sends `X-Wizard-Save: 1` and its own Origin on both calls. Accept a POST only with both (as for the
  switches), and only from the box's own origin.
- Anything other than `200 {"ok": true}` shows "Couldn't save to <App>"; nothing is retried.

Which app: Settings › Text selection menu › Save selected words to lists the installed apps whose `GET` answers this
schema (asked when that page opens, and a few seconds after the shell starts, at most every 6 hours, per device). The
pick is a box preference (`ui-preferences` `saveTo`), so every device saves to the same app; with no pick, the first app
that answers. With none, Save is not in the menu. Save is only offered on words in a chat message, and never in a
private agent's chat or an Incognito chat (as Share).

Apps that take saved words today: Notes (`wizard-notes`, appends to `Saved.md`) and MindFeed (a quote card by that
agent, linking back).
