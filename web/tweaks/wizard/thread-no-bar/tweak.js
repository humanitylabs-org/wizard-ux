/* Hide the bottom bar in an open chat (wizard-ux issue 2120): web/app.js syncImmersive marks #device with
 * thread-nobar while the visible desk shows one Chats window with a thread open; tweak.css hides the bar. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
