export default function setup(api) {
  // The screen is core (web/core/app-checks.js, Settings › Schedules) and shows while this switch is on; the Agent
  // Service (server/app-checks.mjs) reads the same switch and runs no app check while it is off.
  return () => {};
}
