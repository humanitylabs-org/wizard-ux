/* Working chats wait in Sent (wizard-ux issue 2123): read by web/core/chats-inboxrows.js (workInSent: Inbox draws no
 * Working section) and web/core/chats-sent.js (stGroups: Sent › Working lists every running chat). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
