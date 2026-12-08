/* Hold cards within thumb reach (wizard-ux issue 2630): read by web/core/phone-bar.js (WizCore.phoneBar.thumb), which
 * the phone's AI chats card (app-chatsswitch.js) and Apps card (app-appspanel.js) ask. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
