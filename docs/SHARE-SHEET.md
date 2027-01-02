# Wizard share sheet

Share opens **People → Apps → Other apps…**. A normal tap stays inside Wizard; holding a Share control for 500 ms goes straight to the Android/system tray. Nothing sends without a final tap in the receiving app.

## Owner experience

- Tap Share in a reply, quote, code block, selection menu, media viewer, or an app's `WizardApp.share.text / file`.
- **People**: up to 8 targets, the ones you share to most first. Tap one to open that chat with text or a photo staged in its composer.
- **Apps**: apps accepting this kind. Messenger opens one searchable "Send to…" over the sheet for text and links; a picture or file opens Messenger, which asks who.
- **Other apps…**: the existing Android tray, browser share or text-copy fallback. A file that can't leave from a desktop browser says so ("Download it, then send it"), above the media viewer, never nothing.
- Back, Escape or tapping outside closes the sheet and reports `cancelled`; Back never exits.
- With no installed receiver for this kind, sharing goes straight to the existing native/browser path.
- Hold any shell Share control (mouse or touch) for 500 ms to bypass the Wizard sheet. Moving more than 10 px, releasing early or cancelling the pointer cancels the hold. Its following click and WebView context menu are suppressed. `WosChat.bindSharePress` is the one delegated implementation, reusing each control's existing action, not a parallel action per button.
- Hosted callers can explicitly bypass with `WizardApp.share.text({text, direct:true})` or `WizardApp.share.file(file, {direct:true})`.

## Contract

Shell: `WosShareSheet` (`web/core/share-sheet.js`, `web/core/share-sheet.css`), entered from `WosChat.sharePayload / shareFile`. The media viewer uses `shareFileOpen` so its legacy native bridge can report `opened` without pretending that is a delivery receipt. App callers retain `shared | copied | cancelled | unsupported`. A handoff to an app (`deliver`) closes the media viewer first, so the app's own picker (Messenger's Send to…) is on top in the same tap; `WosShareSheet.handoffs()` counts them, and the viewer shows no "Shared" toast for one, because nothing is placed until the owner picks (ux#1630).

```js
WizardApp.share.receive({
  accepts: ['text', 'url', 'image'],                 // also 'file' for apps able to receive generic files
  targets: [{ id, name, detail, used }],            // optional, up to 24, most recent first; used: see Who you share to
  receive: async item => true,                     // only after visibly placed
});
WizardApp.share.targets(list);
WizardApp.share.check();                           // pull again after unlock; also runs on delivery/registration
```

- Kinds: `text`, `url`, `image` (`image/*`) and `file` (every other MIME type). File items contain `{id, kind, file: Blob|File, name, mime, size, title?, text?, target}`. Files are capped at 32 MB before the sheet or native bridge. The sheet previews the filename and an image thumbnail; its object URL is revoked on every close path.
- Pending items and their Blob/File bytes stay in the sheet's closure, never localStorage, URL fragments, base64 globals, or the public diagnostic snapshot. Native base64 encoding happens only after choosing the native path.
- `receive` resolves true only after visible staging (or explicit dismissal for the existing text picker). False or errors leave the item pending. The shell expires items after 30 minutes or on reload.
- `WizAppServices` claims per-app operations once before frames exist. Only a verified same-origin app frame can register, pull or ack its own items. The first live pulling frame claims each item until it closes; two windows cannot stage the same share. Synchronous connections preserve Blob objects; the existing request/response `postMessage` transport structured-clones them without JSON encoding.
- The receiver registry (`localStorage wos.share.receivers.v1`) caches declared kinds and published target names/ids, never shared content. Reviewed Messenger defaults offer text, links, images and files before first open (wizard-os issue 1855), so a window that never opened Messenger still lists it for a PDF or photo from a chat. A runtime registration replaces the default, including older versions that only accept text/URL.
- Messenger stages a shared file (a PDF, an .md) as an attachment in the chosen chat's message box (wizard-messenger issue 314). For **images**, its existing Telegram-only multi-photo tray supports up to 10 photos, with the existing 25 MB input-photo cap and resizing. A shared photo uses that exact staging function, waits while locked, opens the selected chat, and acks only once a tray chip is painted. Unsupported chat networks, full trays, decode/size failures, navigation during preparation, or cancelling the image recipient picker leave it pending. Retrying is through `WizardApp.share.check()`; undelivered shares are not durable across a shell reload.
- Published targets (wizard-ux issue 1627, on for everyone) (id, name, detail only, in the app's order; no activity times, never shared content) are also kept on the box in the owner's Files, `Pages/wizard-share/people.json`, through the Agent Service Pages file API (owner only, versioned, merged per app on a 409). The People row uses this browser's own copy when it has one, else the box's, so a window that never opened Messenger still lists its people. Read ahead at load, when the viewer opens a file and on every share (cached 60 s, never waited on); written about 2 s after a changed list (and at load, a list this browser cached before, only for an app the box holds nothing for, so a stale device never overwrites a newer list), at most every 30 s; an empty list (signed out) clears it.
- Apps keep their own auth, CSRF and final send paths. Ranking: see Who you share to; then this browser's recent shares (`wos.share.recent.v1`), recent activity and the app's own order.

## Picking a file from inside an app (wizard-os issue 1856, switch `wizard/quick-file-share`, off by default)

- `WizardApp.share.pick({ from: 'chats' | 'files', target })`, right after a tap, opens the shell's own picker (`WosFiles.pick`, `core/files.js`) over the app: files in the owner's AI chats (20 chats at a time, newest first, private agents' chats included because he picks it himself) or the folders of Wizard Files. It resolves true once the picker is open; `pick({ check: true })` says whether this Wizard offers it.
- One tap on a file reads it and leaves it pending for the window that asked, with the `target` the app named. It arrives through that app's `receive`, like any share, so the app stages it and the owner sends it. The app never gets the lists, only that file. Files over 32 MB can't be picked.
- With the switch on, a file card in Chats also has Share beside Download: the same share list as the media viewer's Share.

## Not included

A manifest share declaration; Android inbound shares landing here (currently handled by the Share to Wizard picker in `web/device.js`). Physical Android intent delivery remains a device acceptance check; browser tests stub the native bridge, not an Android OS tray.

## Send from the share sheet (wizard-ux#3074, on for everyone)

- Text or a link shared to a Messenger person (People row, or the picker below) opens a send sheet over the share sheet: the person, the network, "Sends as <agent> · <owner>'s agent" for an agent's reply, the exact text that goes out (Messenger's `From <agent>` line on a bridged chat, shown above the editable words), Cancel and Send. Photos and files keep the handoff above.
- The sheet asks Messenger `POST <messenger>/api/agent-send` (`X-Wizard-Send: 1`, same origin) with `{chat_id, text, as_agent?, preview: true}` and no `request_id`, so it can never send; a Messenger that answers it gives `network_label` and the outgoing `text` (then it adds the From line itself). A Messenger that refuses it (wizard-messenger#878 needs a request id) leaves the sheet's own rule: every chat whose detail isn't only Messenger/Wizard shows the From line, and that line is sent as part of the words with no `as_agent`, so what the owner saw is what arrives; a Wizard chat gets `as_agent` (Messenger's label). A 404 without `state: failed` (a Messenger without the route) falls back to today's handoff.
- Only a trusted tap on Send posts `{chat_id, text, as_agent?, request_id}`; Messenger sends in the background and the request id makes a repeat one message. Both sheets close at once and a slim bar (no scrim) above the chat's composer says "Sent to <name> · Open chat · Dismiss" (fades after 6 s; Open chat opens Messenger at `#chat=<id>`), "Couldn't send to <name> · Open chat" (stages the exact text in that chat), or "Messenger is locked · Unlock" (opens Messenger; the bar then offers Send once more).
- Back, Escape or a tap outside closes only the send sheet (`back()` answers `share-send`), back to the share sheet; nothing is sent. The text is never stored.

## Who you share to, and one picker (wizard-ux#3440, on for everyone)

- Every real share to a person or group is counted once: Messenger accepted the send, or the item was handed to the app for that chat. A cancelled pick is not. The times (newest 12 a chat, last 60 days, 100 chats, with the chat's name and network, never the words) are kept on the box in `Pages/wizard-share/used.json` (`{version: 1, used: {'<app id>|<chat id>': {name, detail?, at: [ms, …]}}}`) and in this browser (`wos.share.used.v1`) for when the box is away. Copies merge as a union, so devices sharing at once or coming back from offline lose nothing.
- Each share counts 1 and halves every 14 days. The People row and the picker's Suggested list put the highest first, then recent activity. A chat you share to is listed even when it is not among the targets the app published.
- An app can add its own count (Messenger: forwards made inside Messenger, wizard-messenger#990): `used: [ms, …]` on a published target, or on a row of Messenger's directory. The higher of the two counts is used, so a share both sides saw counts once.
- Messenger in the Apps row (text and links) opens one picker: search, Suggested, then All chats from Messenger's own directory (`GET <messenger>/api/unified/directory`; with no Messenger session in this browser it first asks `api/view/session`, as Messenger's page does). Every pick opens the send sheet, so an agent's reply always goes out as the agent. The list is kept in memory only.
- When Messenger is locked or not set up, the picker shows the people it knows and "Open Messenger"; that opens Messenger with nothing pasted, and a bar offers "Choose" to go on. When the list can't load it offers "Try again" and "Open Messenger".
