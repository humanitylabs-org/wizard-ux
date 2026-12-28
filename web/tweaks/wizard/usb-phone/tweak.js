export default function setup(api) {
  // Nothing to draw: the Agent Service (server/usb-phone.mjs) reads this switch and gives the main agent the USB phone
  // tools only while it is on.
  return () => {};
}
