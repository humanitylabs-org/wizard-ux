# App cards and widgets on Home (`wizard.app-widgets/1`)

Issue: humanitylabs-org/wizard-ux#2219. Switch: `wizard/home-widgets` (off by default; it turns on
`wizard/settings-home`, the Home cards it extends, with it). Code: `web/core/home-cards.js` (`WosHomeCards`).

## What the owner gets

- Every installed app can be pinned to Home with no app work: its **card** shows the app's mark, its badge (the same
  count the shell shows on the dock and desk marks, else the number of items in its inbox feed), the newest item of its
  inbox feed (`GET /<app>/api/inbox`, WizardOS inbox feed v1) and its name. A tap opens the app.
- An app may also offer **widgets** of its own (a chat with one person, today's calendar). Home draws each one as a
  small window of the app's own page.
- Pin and unpin in Settings › Appearance › Apps on Home, or hold the app in Apps (On Wizard Home in its sheet). Hold a
  card on Home and drag it to change the order; app cards and Settings cards share one order.

## The contract (app side)

An app that offers widgets serves `GET /<app>/api/widgets` (JSON):

```json
{
  "schema": "wizard.app-widgets/1",
  "widgets": [
    {
      "id": "chat",
      "name": "Chat",
      "sizes": ["wide", "tall"],
      "page": "/messenger/widget.html?w=chat",
      "options": [
        { "id": "chat", "name": "Chat with", "from": "/messenger/api/widget-chats" }
      ]
    }
  ]
}
```

A bare list (`[ {id, name, sizes, page, options} ]`) is read the same way. 404, 405 and 410 mean "no widgets"
(asked again after 30 minutes); a list is read again after 10 minutes and kept on the device so Home draws at once.

- `id`: `[a-z0-9][a-z0-9-]{0,31}`; `card` is Home's own default card and is never taken from an app. Up to 12 widgets.
- `name`: what Settings and the sheet call it (40 characters).
- `sizes`: any of `small` (one cell, like the other cards), `wide` (two cells), `tall` (two rows). The first one is
  what a new pin uses; the owner can step through the others (Size) in Settings. Missing or empty = `small`.
- `page`: the widget's page. It must stay inside the app's own address (the path its installed `url` sits under);
  anything else is ignored. Home adds `size=<size>` and every chosen option (`<option id>=<choice id>`) to its query.
- `options` (up to 4): what the owner picks when pinning. `id` is `[a-z][a-z0-9_-]{0,23}` (not `size`);
  `choices` is a fixed list `[{ id, name }]`, and/or `from` is a page inside the app answering `{ "choices": [{ id,
  name }] }` (or a bare list), read when the owner looks at the rows. One widget can be pinned several times with
  different choices.

The widget page is a normal page of the app: it loads the app kit (`/wizard-os-home/core/app-client.js`), so it gets
the skin's tokens (Appearance v1), the browser boundary's sandbox and the app's own services exactly like a desk
window (`WizAppServices.attach`). It should paint no background of its own (the card sits on Home) and keep its
actions to what its app already allows (a reply box saves a draft or sends by the app's own rules). Home keeps the
frame loaded through its repaints.

## The pins (shell side)

Pins stay in the owner's one Home file, `Pages/wizard-home/cards.json` (`{ version: 1, pins: [...] }`), changed by item
operation (pin, unpin, move before) as in issue 2174. An app pin is a string in the same list:

    app:<installed app id>/<widget id>[:<size>][?<options as a query>]
    app:messenger/card                 the default card
    app:messenger/chat:tall?chat=ana   Messenger's Chat widget, tall, with Ana

App pins are kept in the file while the switch is off (they are only drawn while it is on), so turning it off and
on again loses nothing. A pin for an app that is not installed is not drawn and waits.
