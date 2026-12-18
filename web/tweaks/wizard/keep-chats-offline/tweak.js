// Keep chats on this device (wizard-ux issue 3132): read by live.js (WizLive.keepChats, beside the thread cache) and
// the Settings › Chats panel (core/settings.js); nothing runs here.
export default function setup(api) {
  return () => {};
}
