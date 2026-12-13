/* Alerts look like alerts (humanitylabs-org/wizard-ux#2867): core/notif-bell.js WosBell.alertLabel and the rows that read
 * it (core/chats-inboxrows.js, core/chats-notes.js), the From alert quote (core/skin-host-tweaks.js, core/chats-tracker.js)
 * and the Android push sub-text (core/android-relay.js tells the phone app) check the switch; nothing runs here. */
export default function setup(api) {
  return () => {};
}
