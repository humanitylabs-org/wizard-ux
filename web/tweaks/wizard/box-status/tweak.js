export default function setup(api) {
  // Nothing to draw: the Agent Service (server/box-status.mjs) reads this switch and gives agents the box_* tools only
  // while it is on.
  return () => {};
}
