/* Chats on its own home-screen icon (humanitylabs-org/wizard-os#1103): web/core/home-screen-apps.js offers Chats to
 * the Android app's home-screen pin and web/core/single-app-session.js opens that icon as Chats full screen, both while
 * this switch is on. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
