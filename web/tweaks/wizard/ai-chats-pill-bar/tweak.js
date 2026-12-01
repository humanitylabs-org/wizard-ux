/* AI chats pill bar (wizard-ux issue 2235): read by web/core/chats-sent.js (topTabs.pills, the title without its ▾, Sent's
 * Working and Done), web/core/chats-inboxrows.js (no Working section in Inbox), web/core/chats-listpaint.js (the bar on
 * the new-chat button's row), web/core/thread-swipe-back.js (the list swipe) and web/core/chats-swipe.js (no row swipe).
 * The look is in tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
