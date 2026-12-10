# Snooze = lowest priority, bottom of the list (`snoozeOrder: 'last'`)

One-tap Snooze is on for everyone (humanitylabs-org/wizard-ux#2665; it was Miguel's `miguel/snooze-someday` tweak).
`WosSkinHost.snoozeOrder` is always `'last'`; `web/live.js` and `web/core/chats.js` read only that host value. A page
without a skin host (unit harnesses) reads `'default'`: collapsed Snoozed section, Snoozed filter, approvals/errors keep
their priority. `api.nav.snoozeOrder('last')` is still accepted from packages and changes nothing.

With `'last'`:

- Deferred settled threads stay in Ready, after every awake row (including approvals) under Newest, Oldest, Priority
  and By subject (one order bar, then awake subjects, then the snoozed tail). No Snoozed section or filter.
- Row and open header read Snoozed, even for an approval, recovery or error; they do not count as waiting or match
  Needs you until restored or replied. The underlying status/attention is untouched, so Restore recovers it.
- A snoozed pin stays saved but renders in Ready until restored. Working, hidden and archived threads keep their place.
- Toast: `Snoozed · bottom of your list`. The Inbox (core/chats-inboxrows.js) and the AI apps lists (activityGroups) draw
  snoozed chats at the bottom of the list, uncounted, with no Snoozed fold (`activityGroups` `asleep`).

Snooze is one tap, no picker, from every Snooze button (the open chat's header, a row's menu or swipe, ⌥Z):
`core/chats-rowacts.js` threadAct → `WosBoomerang.someday({ restore: true })` → the routed Defer disposition. An
archived thread is restored first; if the defer then fails the error says it was restored to Ready. A package may still
intercept Snooze (`api.nav.intercept('snooze', fn)`). Remind me (the scheduled reminder picker) is unchanged.

Tests: `tests/snooze-last*.test.mjs` (host gate on/off, grouping/sort on/off, indicators, restore sequencing,
one-tap Snooze).
