/* Chat tabs at the bottom (wizard-ux issues 2220 and 2247): read by web/core/chats-sent.js (topTabs.bottomOn) and
 * web/core/chats-listpaint.js (the list's own top menu, unchanged, drawn at its foot); Messenger follows the shell's
 * data-tweaks for Human chats. The orb without its ring is in tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
