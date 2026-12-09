/* Twin chats (wizard-ux issue 2160): read by web/core/chats-sent.js (topTabs.ai: the shared one-row header),
 * web/app-windows.js and web/desktop/desktop-windows.js (the Human chats window title, the data-twin marks) and by
 * Messenger (wizard-messenger static/unified.js, its twin header). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
