/* Search behind a small icon (wizard-os issue 1113): read by web/core/chats-listpaint.js (no search row; the field
 * opens in the header), chats-sent.js (titleBar `field`) and chats-bind.js (an empty field put away on blur). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
