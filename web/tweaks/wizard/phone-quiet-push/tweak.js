// One quiet phone notification (humanitylabs-org/notifications issue 34): the work is in core/android-relay.js, which
// copies this switch to the Android app, and in the Android app (notify/AppPush, QuietPushPolicy, badge/UnreadNotification).
export default function setup(api) { return () => {}; }
