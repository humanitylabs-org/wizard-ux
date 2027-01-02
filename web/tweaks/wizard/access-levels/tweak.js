/* Access levels (wizard-agent-service#1089). Settings › AI, the Welcome and the repair card are core
 * (web/core/access-levels.js) and show while this switch is on; the Agent Service (server/access-levels.mjs) reads the
 * same switch and answers nothing else while it is off. */
export default function setup(api) {
  return () => {};
}
