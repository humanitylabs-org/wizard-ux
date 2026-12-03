/* Private agent ready ahead (wizard-agent-service issue 809): core/welcome.js and the Agent Service
 * (server/private-first.mjs) read this switch. Nothing to set up here. */
export default function setup(api) {
  return () => {};
}
