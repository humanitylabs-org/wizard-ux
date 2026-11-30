/* Inbox: the 3 things that matter now (wizard-agent-service issue 771, wizard-ux issue 2195): the box ranks what waits
 * for you, sends at most one "N things need your attention" ping an hour and caps urgent interrupts at 2 an hour. */
export default function setup(api) {
  // Read by Chats while it is on: core/chats-attention.js reads the box's ranked list and feed and sends presence, and
  // core/chats-inboxrows.js draws Inbox as the top 3, "N more waiting" and the quiet feed. Nothing runs here.
  return () => {};
}
