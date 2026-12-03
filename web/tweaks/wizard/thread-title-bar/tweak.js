/* Open chat header like the Chats title bar (wizard-ux issue 2330): read by web/core/chats-threadpaint.js
 * (WizCore.threadTitleBarOn: no status tile, the rows' mark after the title) and web/core/chats-events.js (an open chat
 * repaints when it flips). Its look is in tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
