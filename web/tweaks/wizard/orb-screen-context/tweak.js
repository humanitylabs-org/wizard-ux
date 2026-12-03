// Orb knows what you're watching (humanitylabs-org/wizard-ux issue 2301): the work is in core/android-relay.js, which
// copies this switch to the Android app, in the Android app (everywhere/ScreenContext, MediaWatch, EverywhereService) and
// in the Agent Service (server/screen-context.mjs), which turns the packet into the agent's Screen context.
export default function setup(api) { return () => {}; }
