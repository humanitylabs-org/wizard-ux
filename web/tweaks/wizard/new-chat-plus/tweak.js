/* Plain plus on New chat (wizard-ux issue 2502): web/core/chats-listpaint.js reads this switch when it draws the phone
 * Agents list's New chat button (penFab) and keeps the plain plus; web/core/chats-events.js repaints the lists when it
 * flips. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
