/* Double-tap Chats for Inbox (wizard-ux issue 2373): web/app-chatsswitch.js reads this switch on the Chats tile's tap
 * (csDouble/csInbox) and turns a double tap into Inbox at the top. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
