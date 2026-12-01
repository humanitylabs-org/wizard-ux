/* Chat tabs at the bottom (wizard-ux issue 2220): read by web/core/chats-sent.js (topTabs.bottom, and the AI chats row
 * without its tabs) and web/core/chats-listpaint.js (the row at the bottom of the main list); Messenger follows the
 * shell's data-tweaks for Human chats (wizard-messenger issue 528). The look and the orb without its ring are in
 * tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
